// Frontend logic for the Library Booking System.
// All requests go to /api/..., which nginx forwards to the API container.

let allBooks = [];
let selectedBook = null;

const $ = (id) => document.getElementById(id);

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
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

function renderBooks() {
  const term = $('search').value.trim().toLowerCase();
  const books = allBooks.filter((b) =>
    [b.title, b.author, b.genre].some((v) => String(v || '').toLowerCase().includes(term)));

  if (!books.length) {
    $('books').innerHTML = '<p class="muted">No books match your search.</p>';
    return;
  }

  $('books').innerHTML = books.map((b) => `
    <article class="card">
      <span class="genre">${escapeHtml(b.genre)}</span>
      <h3>${escapeHtml(b.title)}</h3>
      <p class="author">${escapeHtml(b.author)}</p>
      <p class="avail ${b.available ? '' : 'none'}">
        ${b.available ? `${b.available} of ${b.copies} available` : 'All copies booked'}
      </p>
      <button data-id="${escapeHtml(b.book_id)}" ${b.available ? '' : 'disabled'}>Book this</button>
    </article>`).join('');
}

async function loadBooks() {
  try {
    allBooks = await api('/books');
    renderBooks();
  } catch (err) {
    $('books').innerHTML = `<p class="error">Could not load books: ${escapeHtml(err.message)}</p>`;
  }
}

function openDialog(bookId) {
  selectedBook = allBooks.find((b) => b.book_id === bookId);
  if (!selectedBook) return;
  $('dialog-title').textContent = `Book "${selectedBook.title}"`;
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
$('my-bookings').addEventListener('click', (e) => {
  const id = e.target.dataset.cancel;
  if (id) cancelBooking(id);
});
$('search').addEventListener('input', renderBooks);
$('book-form').addEventListener('submit', submitBooking);
$('cancel-dialog').addEventListener('click', () => $('book-dialog').close());
$('lookup').addEventListener('submit', (e) => {
  e.preventDefault();
  loadMyBookings($('lookup-id').value.trim());
});

loadBooks();
