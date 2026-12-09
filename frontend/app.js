// Frontend for the CloudBound library booking site.
// All requests go to /api/..., which nginx forwards to the API container.

let allBooks = [];
let selectedBook = null;
let selectedGenre = 'All';

const $ = (id) => document.getElementById(id);

// Cover colours for each genre (any other genre gets one picked from its name)
const genreColours = {
  'Fiction': '#7a3e1d',
  'Science': '#1f5f7a',
  'Computer Science': '#2f4858',
  'Caribbean Literature': '#2e7d4f',
  "Children's": '#b5562a',
  'Arts & Crafts': '#6b4e8a',
  'General': '#5a5a5a',
};
const extraColours = ['#8a3b3b', '#3d5a80', '#5c6b2e', '#7b5e2a', '#4a4e69'];

function coverColour(genre) {
  if (genreColours[genre]) return genreColours[genre];
  let n = 0;
  for (const ch of String(genre)) n += ch.charCodeAt(0);
  return extraColours[n % extraColours.length];
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function coverHtml(book, size = '') {
  return `<div class="cover ${size}" style="background:${coverColour(book.genre)}">
      <span class="c-title">${escapeHtml(book.title)}</span>
      <span class="c-author">${escapeHtml(book.author)}</span>
    </div>`;
}

function toast(message) {
  const el = $('toast');
  el.textContent = message;
  el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), 3000);
}

async function api(path, options = {}) {
  const res = await fetch(`/api${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

function renderGenres() {
  const counts = { All: allBooks.length };
  for (const b of allBooks) counts[b.genre] = (counts[b.genre] || 0) + 1;
  $('genres').innerHTML = Object.keys(counts).map((g) => `
    <button type="button" class="genre ${g === selectedGenre ? 'active' : ''}" data-genre="${escapeHtml(g)}">
      ${escapeHtml(g)}<span>(${counts[g]})</span>
    </button>`).join('');
}

function renderBooks() {
  const term = $('search').value.trim().toLowerCase();
  const books = allBooks.filter((b) =>
    (selectedGenre === 'All' || b.genre === selectedGenre) &&
    [b.title, b.author, b.genre].some((v) => String(v || '').toLowerCase().includes(term)));

  $('shelf-title').textContent = selectedGenre === 'All' ? 'All books' : selectedGenre;
  $('shelf-count').textContent = `${books.length} ${books.length === 1 ? 'book' : 'books'}`;

  if (!books.length) {
    $('books').innerHTML = '<p class="muted">No books match your search.</p>';
    return;
  }

  $('books').innerHTML = books.map((b) => `
    <div class="book">
      ${coverHtml(b)}
      <span class="title">${escapeHtml(b.title)}</span>
      <span class="author">${escapeHtml(b.author)}</span>
      <span class="avail ${b.available ? '' : 'none'}">
        ${b.available ? `${b.available} of ${b.copies} available` : 'All copies booked'}
      </span>
      <button data-id="${escapeHtml(b.book_id)}" ${b.available ? '' : 'disabled'}>${b.available ? 'Book this' : 'Unavailable'}</button>
    </div>`).join('');
}

async function loadBooks() {
  try {
    allBooks = await api('/books');
    renderGenres();
    renderBooks();
  } catch (err) {
    $('books').innerHTML = `<p class="error">Could not load books: ${escapeHtml(err.message)}</p>`;
  }
}

function openDialog(bookId) {
  selectedBook = allBooks.find((b) => b.book_id === bookId);
  if (!selectedBook) return;
  $('dialog-cover').outerHTML = coverHtml(selectedBook, 'small').replace('<div class="cover small"', '<div id="dialog-cover" class="cover small"');
  $('dialog-title').textContent = selectedBook.title;
  $('dialog-author').textContent = selectedBook.author;
  $('form-error').textContent = '';
  $('book-form').reset();
  $('book-form').pickup_date.min = new Date().toISOString().slice(0, 10);
  $('book-dialog').showModal();
}

async function submitBooking(event) {
  event.preventDefault();
  const form = event.target;
  const payload = {
    book_id: selectedBook.book_id,
    student_name: form.student_name.value,
    student_id: form.student_id.value,
    pickup_date: form.pickup_date.value,
  };
  try {
    await api('/bookings', { method: 'POST', body: JSON.stringify(payload) });
    $('book-dialog').close();
    toast(`Booked "${selectedBook.title}" for ${payload.pickup_date}.`);
    $('lookup-id').value = payload.student_id;
    await Promise.all([loadBooks(), loadMyBookings(payload.student_id)]);
  } catch (err) {
    $('form-error').textContent = err.message;
  }
}

async function loadMyBookings(studentId) {
  const box = $('my-bookings');
  box.innerHTML = '<p class="muted">Loading...</p>';
  try {
    const bookings = await api(`/bookings?student_id=${encodeURIComponent(studentId)}`);
    if (!bookings.length) {
      box.innerHTML = '<p class="muted">No bookings found for this student ID.</p>';
      return;
    }
    box.innerHTML = `
      <table>
        <thead><tr><th>Book</th><th>Pickup date</th><th>Status</th><th></th></tr></thead>
        <tbody>
          ${bookings.map((b) => `
            <tr>
              <td>${escapeHtml(b.book_title)}</td>
              <td>${escapeHtml(b.pickup_date)}</td>
              <td class="status-${escapeHtml(b.status)}">${escapeHtml(b.status)}</td>
              <td>${b.status === 'active' ? `<button class="danger" data-cancel="${escapeHtml(b.booking_id)}">Cancel</button>` : ''}</td>
            </tr>`).join('')}
        </tbody>
      </table>`;
  } catch (err) {
    box.innerHTML = `<p class="error">${escapeHtml(err.message)}</p>`;
  }
}

async function cancelBooking(bookingId) {
  try {
    await api(`/bookings/${encodeURIComponent(bookingId)}`, { method: 'DELETE' });
    toast('Booking cancelled.');
    await Promise.all([loadBooks(), loadMyBookings($('lookup-id').value.trim())]);
  } catch (err) {
    toast(err.message);
  }
}

$('books').addEventListener('click', (e) => {
  const id = e.target.dataset.id;
  if (id) openDialog(id);
});
$('genres').addEventListener('click', (e) => {
  const tile = e.target.closest('.genre');
  if (!tile) return;
  selectedGenre = tile.dataset.genre;
  renderGenres();
  renderBooks();
});
$('my-bookings').addEventListener('click', (e) => {
  const id = e.target.dataset.cancel;
  if (id) cancelBooking(id);
});
$('search').addEventListener('input', () => {
  document.getElementById('browse').scrollIntoView({ behavior: 'smooth' });
  renderBooks();
});
$('book-form').addEventListener('submit', submitBooking);
$('cancel-dialog').addEventListener('click', () => $('book-dialog').close());
$('lookup').addEventListener('submit', (e) => {
  e.preventDefault();
  loadMyBookings($('lookup-id').value.trim());
});

loadBooks();
