document.addEventListener('DOMContentLoaded', async () => {
  await initNavbar('admin');

  if (!window.currentUser || window.currentUser.role !== 'admin') {
    window.location.href = '/login.html';
    return;
  }

  await Promise.all([loadStats(), loadAdminProducts()]);

  document.getElementById('publishForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    const msg = document.getElementById('publishMsg');
    const formData = new FormData(form);

    const res = await fetch('/api/products', { method: 'POST', body: formData });
    const data = await res.json();

    msg.classList.remove('hidden');
    if (res.ok) {
      msg.className = 'mb-4 text-xs px-3 py-2 rounded-lg bg-emerald-500/20 border border-emerald-500 text-emerald-300';
      msg.textContent = `✅ "${data.name}" publicado correctamente.`;
      form.reset();
      await Promise.all([loadStats(), loadAdminProducts()]);
    } else {
      msg.className = 'mb-4 text-xs px-3 py-2 rounded-lg bg-[#ff2a2a]/20 border border-[#ff2a2a] text-red-300';
      msg.textContent = data.error || 'Error al publicar.';
    }
  });
});

async function loadStats() {
  const res = await fetch('/api/admin/stats');
  const data = await res.json();

  document.getElementById('statTotalProducts').textContent = data.products.total;
  document.getElementById('statNuevos').textContent = data.products.nuevos;
  document.getElementById('statUsados').textContent = data.products.usados;
  document.getElementById('statUsers').textContent = data.users;
  document.getElementById('statComments').textContent = data.comments;

  const topList = document.getElementById('topProductsList');
  topList.innerHTML = data.topProducts.length
    ? data.topProducts.map((p, i) => `
        <div class="flex items-center gap-3 bg-[#0a0a0a] border border-zinc-800 rounded-xl p-3">
          <span class="text-lg font-black text-[#ccff00] w-6 text-center">#${i + 1}</span>
          <img src="${escapeHTML(p.image_url)}" class="w-12 h-12 rounded-lg object-cover bg-zinc-900" />
          <div class="flex-1 min-w-0">
            <p class="text-sm font-bold truncate">${escapeHTML(p.name)}</p>
            <p class="text-xs text-zinc-400">${escapeHTML(p.brand)} · ${escapeHTML(p.condition)}</p>
          </div>
          <span class="text-xs font-black bg-zinc-800 px-2.5 py-1 rounded">💬 ${p.comments_count}</span>
        </div>
      `).join('')
    : '<p class="text-xs text-zinc-500">Aún no hay productos publicados.</p>';
}

async function loadAdminProducts() {
  const res = await fetch('/api/products');
  const products = await res.json();
  const tbody = document.getElementById('adminProductsTable');

  tbody.innerHTML = products.map((p) => `
    <tr>
      <td class="py-3 flex items-center gap-3">
        <img src="${escapeHTML(p.image_url)}" class="w-10 h-10 rounded object-cover" />
        <span class="font-bold">${escapeHTML(p.name)}</span>
      </td>
      <td class="py-3 text-zinc-400">${escapeHTML(p.brand)}</td>
      <td class="py-3">US ${escapeHTML(p.size)}</td>
      <td class="py-3">
        <span class="text-[10px] font-black uppercase px-2 py-0.5 rounded ${p.condition === 'nuevo' ? 'bg-[#ccff00] text-black' : 'bg-[#ff2a2a] text-white'}">
          ${escapeHTML(p.condition)}
        </span>
      </td>
      <td class="py-3 font-bold">$${Number(p.price).toFixed(2)}</td>
      <td class="py-3 text-right">
        <button onclick="deleteProduct(${p.id})" class="text-xs text-red-400 hover:text-red-300 font-bold uppercase">Eliminar</button>
      </td>
    </tr>
  `).join('');
}

async function deleteProduct(id) {
  if (!confirm('¿Eliminar este sneaker del catálogo?')) return;
  const res = await fetch(`/api/products/${id}`, { method: 'DELETE' });
  if (res.ok) await Promise.all([loadStats(), loadAdminProducts()]);
}