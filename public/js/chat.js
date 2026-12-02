const socket = io();
let currentRoom = 'general';

document.addEventListener('DOMContentLoaded', async () => {
  await initNavbar('chat');

  if (!window.currentUser) {
    window.location.href = '/login.html';
    return;
  }

  document.getElementById('tabGeneral').addEventListener('click', () => switchTab('general'));
  document.getElementById('tabPrivate').addEventListener('click', () => switchTab('private'));
  document.getElementById('chatForm').addEventListener('submit', sendMessage);

  // Revisar si viene desde un sneaker específico (?tab=private&product=...)
  const params = new URLSearchParams(window.location.search);
  const productParam = params.get('product');
  if (productParam) {
    document.getElementById('chatInput').value = `Hola, me interesa el par: ${productParam}. ¿Sigue disponible?`;
  }

  if (params.get('tab') === 'private') {
    await switchTab('private');
  } else {
    await switchTab('general');
  }
});

async function switchTab(tab) {
  const tabGen = document.getElementById('tabGeneral');
  const tabPriv = document.getElementById('tabPrivate');
  const sidebar = document.getElementById('adminSidebar');
  const container = document.getElementById('chatContainer');

  if (tab === 'general') {
    tabGen.className = 'px-5 py-2.5 rounded-lg text-xs font-black uppercase bg-[#ccff00] text-black';
    tabPriv.className = 'px-5 py-2.5 rounded-lg text-xs font-black uppercase bg-[#141414] border border-zinc-800 text-zinc-300 hover:text-white';
    sidebar.classList.add('hidden');
    container.className = 'md:col-span-4 bg-[#141414] border border-zinc-800 rounded-2xl flex flex-col overflow-hidden';
    await joinAndLoadRoom('general', '🌐 Chat General (Comunidad)');
  } else {
    tabPriv.className = 'px-5 py-2.5 rounded-lg text-xs font-black uppercase bg-[#ccff00] text-black';
    tabGen.className = 'px-5 py-2.5 rounded-lg text-xs font-black uppercase bg-[#141414] border border-zinc-800 text-zinc-300 hover:text-white';

    if (window.currentUser.role === 'admin') {
      sidebar.classList.remove('hidden');
      container.className = 'md:col-span-3 bg-[#141414] border border-zinc-800 rounded-2xl flex flex-col overflow-hidden';
      await loadAdminConversations();
    } else {
      sidebar.classList.add('hidden');
      container.className = 'md:col-span-4 bg-[#141414] border border-zinc-800 rounded-2xl flex flex-col overflow-hidden';
      await joinAndLoadRoom(`private_${window.currentUser.id}`, '🔒 Chat Privado con el Administrador');
    }
  }
}

async function loadAdminConversations() {
  const res = await fetch('/api/chat/conversations');
  const convs = await res.json();
  const list = document.getElementById('conversationsList');

  if (!convs.length) {
    list.innerHTML = '<p class="text-xs text-zinc-500">No hay clientes registrados aún.</p>';
    document.getElementById('messagesBox').innerHTML = '';
    return;
  }

  list.innerHTML = convs.map((c) => `
    <button onclick="joinAndLoadRoom('private_${c.client_id}', '🔒 Chat con ${escapeHTML(c.username)}')"
      class="w-full text-left px-3 py-2.5 rounded-lg bg-[#0a0a0a] border border-zinc-800 hover:border-[#ccff00] transition flex items-center justify-between">
      <span class="text-sm font-bold truncate">${escapeHTML(c.username)}</span>
      <span class="text-[10px] bg-zinc-800 px-2 py-0.5 rounded text-zinc-300">${c.message_count}</span>
    </button>
  `).join('');

  // Abrir automáticamente la primera conversación
  await joinAndLoadRoom(`private_${convs[0].client_id}`, `🔒 Chat con ${convs[0].username}`);
}

async function joinAndLoadRoom(room, title) {
  currentRoom = room;
  document.getElementById('roomTitle').textContent = title;
  socket.emit('join_room', room);

  const res = await fetch(`/api/chat/messages/${encodeURIComponent(room)}`);
  const messages = await res.json();

  const box = document.getElementById('messagesBox');
  box.innerHTML = messages.length
    ? messages.map(renderMessage).join('')
    : '<p id="emptyChatMsg" class="text-xs text-zinc-500 text-center py-8">Inicia la conversación aquí.</p>';
  box.scrollTop = box.scrollHeight;
}

function renderMessage(m) {
  const isMe = m.sender_id === window.currentUser.id;
  const adminTag = m.sender_role === 'admin'
    ? '<span class="ml-1 text-[9px] bg-[#ff2a2a] text-white px-1.5 py-0.5 rounded uppercase">Admin</span>'
    : '';

  return `
    <div class="flex ${isMe ? 'justify-end' : 'justify-start'}">
      <div class="max-w-[78%] rounded-xl px-4 py-2.5 ${isMe ? 'bg-[#ccff00] text-black' : 'bg-[#0a0a0a] border border-zinc-800 text-zinc-100'}">
        <div class="flex items-center gap-2 text-[11px] font-bold mb-1 ${isMe ? 'text-black/70' : 'text-[#ccff00]'}">
          <span>${escapeHTML(m.sender_name)}${adminTag}</span>
          <span class="text-[10px] opacity-70">${new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
        </div>
        <p class="text-sm break-words">${escapeHTML(m.content)}</p>
      </div>
    </div>
  `;
}

function sendMessage(e) {
  e.preventDefault();
  const input = document.getElementById('chatInput');
  const content = input.value.trim();
  if (!content || !currentRoom) return;

  socket.emit('send_message', { room: currentRoom, content });
  input.value = '';
}

socket.on('new_message', (msg) => {
  if (msg.room !== currentRoom) return;
  const empty = document.getElementById('emptyChatMsg');
  if (empty) empty.remove();
  const box = document.getElementById('messagesBox');
  box.insertAdjacentHTML('beforeend', renderMessage(msg));
  box.scrollTop = box.scrollHeight;
});

socket.on('admin_conversation_update', () => {
  if (window.currentUser?.role === 'admin' && !document.getElementById('adminSidebar').classList.contains('hidden')) {
    loadAdminConversations();
  }
});