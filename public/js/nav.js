window.escapeHTML = (str = '') =>
  String(str).replace(/[&<>"']/g, (m) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[m]));

window.currentUser = null;

async function initNavbar(activePage) {
  const navEl = document.getElementById('navbar');
  if (!navEl) return;

  try {
    const res = await fetch('/api/auth/me');
    const data = await res.json();
    window.currentUser = data.user;
  } catch {
    window.currentUser = null;
  }

  const u = window.currentUser;
  const linkClass = (page) =>
    page === activePage
      ? 'text-[#ccff00] font-bold'
      : 'text-zinc-300 hover:text-white transition';

  navEl.innerHTML = `
    <div class="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between">
      <a href="/" class="flex items-center gap-2 text-xl font-black tracking-tighter uppercase">
        <span class="bg-[#ccff00] text-black px-2 py-0.5 rounded-sm">KICK</span>
        <span class="text-white">VAULT</span>
      </a>

      <nav class="hidden md:flex items-center gap-6 text-sm uppercase tracking-wider">
        <a href="/" class="${linkClass('catalog')}">Catálogo</a>
        <a href="/chat.html" class="${linkClass('chat')}">Chat en Vivo</a>
        <a href="/contact.html" class="${linkClass('contact')}">Contacto</a>
        ${u?.role === 'admin' ? `<a href="/admin.html" class="${linkClass('admin')}">Panel Admin</a>` : ''}
      </nav>

      <div class="flex items-center gap-3">
        ${u ? `
          <span class="hidden sm:inline text-xs text-zinc-400">
            Hola, <strong class="text-white">${escapeHTML(u.username)}</strong>
            ${u.role === 'admin' ? '<span class="ml-1 px-1.5 py-0.5 bg-[#ff2a2a] text-white text-[10px] rounded uppercase font-bold">Admin</span>' : ''}
          </span>
          <button id="logoutBtn" class="text-xs uppercase font-bold px-3 py-1.5 rounded border border-zinc-700 hover:border-[#ff2a2a] hover:text-[#ff2a2a] transition">
            Salir
          </button>
        ` : `
          <a href="/login.html" class="text-xs uppercase font-black bg-[#ccff00] text-black px-4 py-2 rounded hover:bg-lime-300 transition">
            Ingresar
          </a>
        `}
      </div>
    </div>
    <!-- Menú móvil -->
    <div class="md:hidden border-t border-zinc-800 px-4 py-2 flex justify-around text-xs uppercase tracking-wider bg-[#0a0a0a]">
      <a href="/" class="${linkClass('catalog')}">Catálogo</a>
      <a href="/chat.html" class="${linkClass('chat')}">Chat</a>
      <a href="/contact.html" class="${linkClass('contact')}">Contacto</a>
      ${u?.role === 'admin' ? `<a href="/admin.html" class="${linkClass('admin')}">Admin</a>` : ''}
    </div>
  `;

  const logoutBtn = document.getElementById('logoutBtn');
  if (logoutBtn) {
    logoutBtn.addEventListener('click', async () => {
      await fetch('/api/auth/logout', { method: 'POST' });
      window.location.href = '/';
    });
  }
}