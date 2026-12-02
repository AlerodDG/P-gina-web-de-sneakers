const socket = io();
let activeProductId = null;

document.addEventListener('DOMContentLoaded', async () => {
  await initNavbar('catalog');
  await loadFilterOptions();
  await loadProducts();

  ['conditionFilter', 'brandFilter', 'sizeFilter'].forEach((id) => {
    document.getElementById(id).addEventListener('change', loadProducts);
  });

  let debounceTimer;
  document.getElementById('searchInput').addEventListener('input', () => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(loadProducts, 250);
  });

  document.getElementById('clearFiltersBtn').addEventListener('click', () => {
    document.getElementById('searchInput').value = '';
    document.getElementById('conditionFilter').value = '';
    document.getElementById('brandFilter').value = '';
    document.getElementById('sizeFilter').value = '';
    loadProducts();
  });

  document.getElementById('closeModalBtn').addEventListener('click', closeModal);
  document.getElementById('productModal').addEventListener('click', (e) => {
    if (e.target.id === 'productModal') closeModal();
  });

  document.getElementById('commentForm').addEventListener('submit', submitComment);
});

async function loadFilterOptions() {
  const res = await fetch('/api/products/filters');
  const { brands, sizes } = await res.json();

  const brandSel = document.getElementById('brandFilter');
  brands.forEach((b) => {
    const opt = document.createElement('option');
    opt.value = b;
    opt.textContent = b;
    brandSel.appendChild(opt);
  });

  const sizeSel = document.getElementById('sizeFilter');
  sizes.forEach((s) => {
    const opt = document.createElement('option');
    opt.value = s;
    opt.textContent = `Talla ${s}`;
    sizeSel.appendChild(opt);
  });
}

async function loadProducts() {
  const params = new URLSearchParams();
  const search = document.getElementById('searchInput').value.trim();
  const condition = document.getElementById('conditionFilter').value;
  const brand = document.getElementById('brandFilter').value;
  const size = document.getElementById('sizeFilter').value;

  if (search) params.append('search', search);
  if (condition) params.append('condition', condition);
  if (brand) params.append('brand', brand);
  if (size) params.append('size', size);

  const res = await fetch(`/api/products?${params.toString()}`);
  const products = await res.json();

  const grid = document.getElementById('productsGrid');
  const empty = document.getElementById('emptyState');

  if (!products.length) {
    grid.innerHTML = '';
    empty.classList.remove('hidden');
    return;
  }

  empty.classList.add('hidden');
  grid.innerHTML = products.map((p) => {
    const badgeClass = p.condition === 'nuevo'
      ? 'bg-[#ccff00] text-black'
      : 'bg-[#ff2a2a] text-white';

    return `
      <article onclick='openProductModal(${JSON.stringify(p).replace(/'/g, "&apos;")})'
        class="group cursor-pointer bg-[#141414] border border-zinc-800 hover:border-[#ccff00] rounded-xl overflow-hidden transition flex flex-col">
        <div class="relative h-56 bg-[#0a0a0a] overflow-hidden">
          <img src="${escapeHTML(p.image_url)}" alt="${escapeHTML(p.name)}"
            class="w-full h-full object-cover group-hover:scale-105 transition duration-300" />
          <span class="absolute top-3 left-3 text-[10px] font-black uppercase px-2.5 py-1 rounded ${badgeClass}">
            ${escapeHTML(p.condition)}
          </span>
          <span class="absolute bottom-3 right-3 text-[11px] font-bold bg-black/80 px-2 py-0.5 rounded border border-zinc-700">
            US ${escapeHTML(p.size)}
          </span>
        </div>
        <div class="p-4 flex-1 flex flex-col justify-between">
          <div>
            <p class="text-[11px] uppercase tracking-widest text-zinc-400 font-bold">${escapeHTML(p.brand)}</p>
            <h3 class="text-base font-black uppercase tracking-tight mt-0.5 group-hover:text-[#ccff00] transition">
              ${escapeHTML(p.name)}
            </h3>
          </div>
          <div class="flex items-center justify-between mt-4 pt-3 border-t border-zinc-800/80">
            <span class="text-lg font-black text-white">$${Number(p.price).toFixed(2)}</span>
            <span class="text-xs text-zinc-400">💬 ${p.comments_count}</span>
          </div>
        </div>
      </article>
    `;
  }).join('');
}

async function openProductModal(product) {
  activeProductId = product.id;
  socket.emit('join_product', activeProductId);

  document.getElementById('modalImg').src = product.image_url;
  document.getElementById('modalName').textContent = product.name;
  document.getElementById('modalBrand').textContent = product.brand;
  document.getElementById('modalPrice').textContent = `$${Number(product.price).toFixed(2)}`;
  document.getElementById('modalSize').textContent = `Talla US ${product.size}`;
  document.getElementById('modalDesc').textContent = product.description || 'Sin descripción adicional.';

  const condEl = document.getElementById('modalCondition');
  condEl.textContent = product.condition;
  condEl.className = `text-[10px] font-black uppercase px-2 py-0.5 rounded ${
    product.condition === 'nuevo' ? 'bg-[#ccff00] text-black' : 'bg-[#ff2a2a] text-white'
  }`;

  const chatUrl = `/chat.html?tab=private&product=${encodeURIComponent(`${product.brand} ${product.name} (Talla ${product.size})`)}`;
  document.getElementById('modalChatBtn').href = chatUrl;

  const form = document.getElementById('commentForm');
  const hint = document.getElementById('commentLoginHint');
  if (window.currentUser) {
    form.classList.remove('hidden');
    hint.classList.add('hidden');
  } else {
    form.classList.add('hidden');
    hint.classList.remove('hidden');
  }

  const res = await fetch(`/api/products/${product.id}/comments`);
  const comments = await res.json();
  const list = document.getElementById('commentsList');
  list.innerHTML = comments.length
    ? comments.map(renderComment).join('')
    : '<p id="noCommentsMsg" class="text-xs text-zinc-500">Sé el primero en comentar este par.</p>';

  document.getElementById('productModal').classList.remove('hidden');
}

function closeModal() {
  if (activeProductId) {
    socket.emit('leave_product', activeProductId);
    activeProductId = null;
  }
  document.getElementById('productModal').classList.add('hidden');
}

function renderComment(c) {
  const adminBadge = c.role === 'admin'
    ? '<span class="ml-1 text-[9px] bg-[#ff2a2a] text-white px-1.5 py-0.5 rounded uppercase font-bold">Admin</span>'
    : '';
  return `
    <div class="bg-[#0a0a0a] border border-zinc-800/80 rounded-lg p-2.5">
      <div class="flex items-center justify-between text-xs mb-1">
        <span class="font-bold text-[#ccff00]">${escapeHTML(c.username)}${adminBadge}</span>
        <span class="text-[10px] text-zinc-500">${new Date(c.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
      </div>
      <p class="text-zinc-200 text-xs">${escapeHTML(c.content)}</p>
    </div>
  `;
}

async function submitComment(e) {
  e.preventDefault();
  const input = document.getElementById('commentInput');
  const content = input.value.trim();
  if (!content || !activeProductId) return;

  const res = await fetch(`/api/products/${activeProductId}/comments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content })
  });
  if (res.ok) input.value = '';
}

socket.on('new_comment', (comment) => {
  if (Number(comment.product_id) !== Number(activeProductId)) return;
  const noMsg = document.getElementById('noCommentsMsg');
  if (noMsg) noMsg.remove();
  const list = document.getElementById('commentsList');
  list.insertAdjacentHTML('beforeend', renderComment(comment));
  list.scrollTop = list.scrollHeight;
});