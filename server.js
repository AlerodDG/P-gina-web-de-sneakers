require('dotenv').config();
const express = require('express');
const http = require('http');
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcryptjs');
const session = require('express-session');
const multer = require('multer');
const { Server } = require('socket.io');
const pool = require('./db');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// Asegurar que exista la carpeta de imágenes
const uploadDir = path.join(__dirname, 'public', 'uploads');
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

// Configuración de sesión compartida entre Express y Socket.IO
const sessionMiddleware = session({
  secret: process.env.SESSION_SECRET || 'kickvault_dev_secret',
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    maxAge: 1000 * 60 * 60 * 24 * 7 // 7 días
  }
});

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(sessionMiddleware);
app.use(express.static(path.join(__dirname, 'public')));

// Compartir sesión con Socket.IO
io.engine.use(sessionMiddleware);

// Configuración de Multer para subir imágenes de sneakers
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `sneaker-${Date.now()}-${Math.round(Math.random() * 1e6)}${ext}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 }, // Máx 5MB
  fileFilter: (req, file, cb) => {
    const allowed = /jpeg|jpg|png|webp/;
    const validExt = allowed.test(path.extname(file.originalname).toLowerCase());
    const validMime = allowed.test(file.mimetype);
    if (validExt && validMime) return cb(null, true);
    cb(new Error('Solo se permiten imágenes JPG, PNG o WEBP.'));
  }
});

// Middlewares de protección
function requireAuth(req, res, next) {
  if (!req.session.user) {
    return res.status(401).json({ error: 'Debes iniciar sesión.' });
  }
  next();
}

function requireAdmin(req, res, next) {
  if (!req.session.user || req.session.user.role !== 'admin') {
    return res.status(403).json({ error: 'Acceso denegado. Solo administradores.' });
  }
  next();
}

// ==================== RUTAS DE AUTENTICACIÓN ====================

app.post('/api/auth/register', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password || username.trim().length < 3 || password.length < 6) {
    return res.status(400).json({ error: 'Usuario (mín. 3) y contraseña (mín. 6 caracteres) requeridos.' });
  }

  try {
    const hash = await bcrypt.hash(password, 10);
    const { rows } = await pool.query(
      `INSERT INTO users (username, password_hash, role)
       VALUES ($1, $2, 'cliente')
       RETURNING id, username, role`,
      [username.trim(), hash]
    );
    req.session.user = rows[0];
    res.status(201).json({ user: rows[0] });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'Ese nombre de usuario ya está en uso.' });
    }
    res.status(500).json({ error: 'Error al registrar usuario.' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) {
    return res.status(400).json({ error: 'Completa usuario y contraseña.' });
  }

  try {
    const { rows } = await pool.query('SELECT * FROM users WHERE username = $1', [username.trim()]);
    const user = rows[0];
    if (!user) return res.status(401).json({ error: 'Credenciales inválidas.' });

    const match = await bcrypt.compare(password, user.password_hash);
    if (!match) return res.status(401).json({ error: 'Credenciales inválidas.' });

    req.session.user = { id: user.id, username: user.username, role: user.role };
    res.json({ user: req.session.user });
  } catch (err) {
    res.status(500).json({ error: 'Error al iniciar sesión.' });
  }
});

app.post('/api/auth/logout', (req, res) => {
  req.session.destroy(() => {
    res.json({ ok: true });
  });
});

app.get('/api/auth/me', (req, res) => {
  res.json({ user: req.session.user || null });
});

// ==================== RUTAS DE PRODUCTOS (CATÁLOGO) ====================

app.get('/api/products', async (req, res) => {
  const { condition, brand, size, search } = req.query;
  const conditions = [];
  const params = [];

  if (condition && ['nuevo', 'usado'].includes(condition)) {
    params.push(condition);
    conditions.push(`p.condition = $${params.length}`);
  }
  if (brand) {
    params.push(brand);
    conditions.push(`LOWER(p.brand) = LOWER($${params.length})`);
  }
  if (size) {
    params.push(size);
    conditions.push(`LOWER(p.size) = LOWER($${params.length})`);
  }
  if (search) {
    params.push(`%${search}%`);
    conditions.push(`(p.name ILIKE $${params.length} OR p.brand ILIKE $${params.length})`);
  }

  const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  try {
    const { rows } = await pool.query(
      `SELECT p.*, COUNT(c.id)::int AS comments_count
       FROM products p
       LEFT JOIN comments c ON c.product_id = p.id
       ${whereClause}
       GROUP BY p.id
       ORDER BY p.created_at DESC`,
      params
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: 'Error al cargar sneakers.' });
  }
});

app.get('/api/products/filters', async (req, res) => {
  try {
    const [brands, sizes] = await Promise.all([
      pool.query('SELECT DISTINCT brand FROM products ORDER BY brand ASC'),
      pool.query('SELECT DISTINCT size FROM products ORDER BY size ASC')
    ]);
    res.json({
      brands: brands.rows.map(r => r.brand),
      sizes: sizes.rows.map(r => r.size)
    });
  } catch (err) {
    res.status(500).json({ error: 'Error al cargar filtros.' });
  }
});

app.post('/api/products', requireAdmin, upload.single('image'), async (req, res) => {
  const { name, brand, size, price, condition, description } = req.body;
  if (!req.file) return res.status(400).json({ error: 'Debes subir una imagen del sneaker.' });
  if (!name || !brand || !size || !price || !condition) {
    return res.status(400).json({ error: 'Faltan campos obligatorios.' });
  }

  const imageUrl = `/uploads/${req.file.filename}`;
  try {
    const { rows } = await pool.query(
      `INSERT INTO products (name, brand, size, price, condition, description, image_url, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING *`,
      [name.trim(), brand.trim(), size.trim(), Number(price), condition, description || '', imageUrl, req.session.user.id]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'Error al publicar sneaker.' });
  }
});

app.delete('/api/products/:id', requireAdmin, async (req, res) => {
  try {
    const { rows } = await pool.query('DELETE FROM products WHERE id = $1 RETURNING image_url', [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'Producto no encontrado.' });

    const imageUrl = String(rows[0].image_url || '');
    if (imageUrl.startsWith('/uploads/')) {
      const safeName = path.basename(imageUrl);
      const filePath = path.resolve(uploadDir, safeName);
      if (filePath.startsWith(uploadDir + path.sep) && fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    }
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'Error al eliminar producto.' });
  }
});

// ==================== COMENTARIOS ====================

app.get('/api/products/:id/comments', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT c.id, c.content, c.created_at, u.username, u.role
       FROM comments c
       JOIN users u ON u.id = c.user_id
       WHERE c.product_id = $1
       ORDER BY c.created_at ASC`,
      [req.params.id]
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: 'Error al cargar comentarios.' });
  }
});

app.post('/api/products/:id/comments', requireAuth, async (req, res) => {
  const { content } = req.body;
  if (!content || !content.trim()) {
    return res.status(400).json({ error: 'El comentario no puede estar vacío.' });
  }

  try {
    const { rows } = await pool.query(
      `INSERT INTO comments (product_id, user_id, content)
       VALUES ($1, $2, $3)
       RETURNING id, product_id, content, created_at`,
      [req.params.id, req.session.user.id, content.trim()]
    );
    const fullComment = {
      ...rows[0],
      username: req.session.user.username,
      role: req.session.user.role
    };
    io.to(`product_${req.params.id}`).emit('new_comment', fullComment);
    res.status(201).json(fullComment);
  } catch (err) {
    res.status(500).json({ error: 'Error al guardar comentario.' });
  }
});

// ==================== ESTADÍSTICAS DEL ADMIN ====================

app.get('/api/admin/stats', requireAdmin, async (req, res) => {
  try {
    const [productsStats, usersCount, commentsCount, topProducts] = await Promise.all([
      pool.query(`
        SELECT
          COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE condition = 'nuevo')::int AS nuevos,
          COUNT(*) FILTER (WHERE condition = 'usado')::int AS usados
        FROM products
      `),
      pool.query('SELECT COUNT(*)::int AS total FROM users'),
      pool.query('SELECT COUNT(*)::int AS total FROM comments'),
      pool.query(`
        SELECT p.id, p.name, p.brand, p.image_url, p.condition, COUNT(c.id)::int AS comments_count
        FROM products p
        LEFT JOIN comments c ON c.product_id = p.id
        GROUP BY p.id
        ORDER BY comments_count DESC, p.created_at DESC
        LIMIT 5
      `)
    ]);

    res.json({
      products: productsStats.rows[0],
      users: usersCount.rows[0].total,
      comments: commentsCount.rows[0].total,
      topProducts: topProducts.rows
    });
  } catch (err) {
    res.status(500).json({ error: 'Error al obtener estadísticas.' });
  }
});

// ==================== HISTORIAL Y CONVERSACIONES DE CHAT ====================

app.get('/api/chat/messages/:room', requireAuth, async (req, res) => {
  const { room } = req.params;
  const user = req.session.user;

  // Seguridad: un cliente solo puede leer "general" o su propia sala privada
  if (room !== 'general' && user.role !== 'admin' && room !== `private_${user.id}`) {
    return res.status(403).json({ error: 'No tienes acceso a esta sala.' });
  }

  try {
    const { rows } = await pool.query(
      `SELECT m.id, m.content, m.room, m.created_at, m.sender_id, u.username AS sender_name, u.role AS sender_role
       FROM messages m
       JOIN users u ON u.id = m.sender_id
       WHERE m.room = $1
       ORDER BY m.created_at ASC
       LIMIT 100`,
      [room]
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: 'Error al cargar historial de mensajes.' });
  }
});

// Lista de clientes con conversaciones privadas (solo para admin)
app.get('/api/chat/conversations', requireAdmin, async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT
        u.id AS client_id,
        u.username,
        MAX(m.created_at) AS last_message_at,
        COUNT(m.id)::int AS message_count
      FROM users u
      LEFT JOIN messages m ON m.room = 'private_' || u.id
      WHERE u.role = 'cliente'
      GROUP BY u.id, u.username
      ORDER BY last_message_at DESC NULLS LAST, u.username ASC
    `);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: 'Error al cargar conversaciones.' });
  }
});

// ==================== SOCKET.IO (TIEMPO REAL) ====================

io.on('connection', (socket) => {
  const user = socket.request.session?.user;

  // Unirse a comentarios de un producto (incluso visitantes pueden ver en tiempo real)
  socket.on('join_product', (productId) => {
    socket.join(`product_${productId}`);
  });

  socket.on('leave_product', (productId) => {
    socket.leave(`product_${productId}`);
  });

  // Unirse a salas de chat (solo usuarios autenticados)
  socket.on('join_room', (room) => {
    if (!user) return;
    if (room === 'general' || user.role === 'admin' || room === `private_${user.id}`) {
      socket.join(room);
    }
  });

  socket.on('send_message', async ({ room, content }) => {
    if (!user || !content || !content.trim()) return;

    // Validar permisos de sala
    const isAllowed = room === 'general' || user.role === 'admin' || room === `private_${user.id}`;
    if (!isAllowed) return;

    let receiverId = null;
    if (room.startsWith('private_')) {
      const clientId = parseInt(room.replace('private_', ''), 10);
      if (user.role === 'admin') {
        receiverId = clientId;
      } else {
        // Buscar ID del primer admin para registrar el destinatario
        const adminRes = await pool.query("SELECT id FROM users WHERE role = 'admin' LIMIT 1");
        receiverId = adminRes.rows[0]?.id || null;
      }
    }

    try {
      const { rows } = await pool.query(
        `INSERT INTO messages (sender_id, receiver_id, content, room)
         VALUES ($1, $2, $3, $4)
         RETURNING id, content, room, created_at, sender_id`,
        [user.id, receiverId, content.trim(), room]
      );

      const messagePayload = {
        ...rows[0],
        sender_name: user.username,
        sender_role: user.role
      };

      io.to(room).emit('new_message', messagePayload);
      // Notificar al admin si un cliente inició/envió mensaje privado
      if (room.startsWith('private_') && user.role === 'cliente') {
        io.emit('admin_conversation_update', { client_id: user.id, username: user.username });
      }
    } catch (err) {
      console.error('Error guardando mensaje:', err);
    }
  });
});

// Manejo de errores de Multer
app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError || err.message.includes('imágenes')) {
    return res.status(400).json({ error: err.message });
  }
  next(err);
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`🔥 KICKVAULT corriendo en http://localhost:${PORT}`);
});