const form = document.getElementById('jobForm');
const statusEl = document.getElementById('status');

function setStatus(text, type = 'info') {
  statusEl.textContent = text;
  statusEl.style.color = type === 'error' ? '#ef4444' : type === 'success' ? '#16a34a' : '#6b7280';
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const submitBtn = e.submitter || form.querySelector('button[type="submit"]');
  submitBtn.disabled = true;
  setStatus('Creating deal in Pipedrive...');

  const formData = new FormData(form);
  const payload = Object.fromEntries(formData.entries());

  try {
    const res = await fetch('https://eocln49eeyx8psg.m.pipedream.net', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data?.error || 'Request failed');
    }
    setStatus('Deal created successfully!', 'success');
    form.reset();
  } catch (err) {
    setStatus(`Error: ${err.message}`, 'error');
  } finally {
    submitBtn.disabled = false;
  }
});


