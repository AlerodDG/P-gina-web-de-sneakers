require('dotenv').config();
const express = require('express');
const http = require('http');
const path = require('path');
const bcrypt = require('bcryptjs');
const session = require('express-session');
const multer = require('multer');
const cloudinary = require('cloudinary').v2;
const { Server } = require('socket.io');
const pool = require('./db');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// Configuración de Cloudinary
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET
});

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

// Configuración de Multer en memoria para subir a Cloudinary
const storage = multer.memoryStorage();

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

function uploadToCloudinary(buffer) {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      { folder: 'kickvault' },
      (error, result) => {
        if (error) return reject(error);
        resolve(result);
      }
    );
    stream.end(buffer);
  });
}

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

  try {
    const uploadResult = await uploadToCloudinary(req.file.buffer);
    const imageUrl = uploadResult.secure_url