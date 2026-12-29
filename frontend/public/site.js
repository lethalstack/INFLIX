const params = new URLSearchParams(location.search);
const form = document.querySelector('#contact');
if (form) {
  const { sender, email, topic, message } = form.elements;
  const notice = document.querySelector('#notice');
  const status = form.querySelector('[role=status]');
  const requestedTopic = params.get('topic');
  if (['feature', 'bug', 'safety'].includes(requestedTopic)) topic.value = requestedTopic;
  function update() {
    notice.hidden = topic.value !== 'safety';
    document.querySelector('#count').textContent = message.value.length + ' / 1900';
  }
  update();
  form.oninput = update;
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (!sender.value.trim() || message.value.trim().length < 5) {
      status.textContent = 'Enter a name and at least five characters in your message.';
      return;
    }
    const button = form.querySelector('button');
    button.disabled = true;
    status.textContent = 'Sending…';
    try {
      const response = await fetch('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: notice.hidden ? topic.value : 'other',
          email: email.value.trim(),
          message:
            (notice.hidden ? '' : '[Child safety]\n') +
            'From ' +
            sender.value.trim() +
            '\n' +
            message.value.trim(),
        }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        status.textContent = data.error || 'Please try again.';
        return;
      }
      form.reset();
      update();
      status.textContent = 'Thank you. INFLIX received your message.';
    } catch {
      status.textContent = 'Could not confirm delivery. Check your connection and try again.';
    } finally {
      button.disabled = false;
    }
  };
}
const feed = document.querySelector('#feed');
if (feed) {
  const key = params.get('post');
  const article = /^\d+$/.test(key) && document.querySelectorAll('.story')[Number(key)];
  if (article) {
    feed.hidden = document.querySelector('.intro').hidden = true;
    article.hidden = false;
    document.title = article.querySelector('h1').textContent + ' · INFLIX';
  }
  const filters = feed.querySelectorAll('button');
  filters.forEach(
    (button) =>
      (button.onclick = () => {
        const category = button.textContent.trim();
        filters.forEach((b) => b.setAttribute('aria-pressed', String(b === button)));
        feed
          .querySelectorAll('.posts .post')
          .forEach((a) => (a.hidden = category !== 'All' && category !== a.dataset.category));
      }),
  );
}

// Keep native disclosures as the fallback when scripts are disabled.
const questions = document.querySelectorAll('.chapter details');
let current;
questions.forEach((item, index) => {
  const button = document.createElement('button');
  const panel = document.createElement('div');
  const content = document.createElement('div');
  button.className = 'question';
  button.textContent = item.querySelector('summary').textContent;
  panel.className = 'answer';
  panel.id = 'answer-' + index;
  button.setAttribute('aria-controls', panel.id);
  content.append(item.querySelector('p'));
  panel.append(content);
  function setExpanded(open) {
    button.setAttribute('aria-expanded', String(open));
    panel.inert = !open;
  }
  setExpanded(false);
  button.onclick = () => {
    const expand = current !== setExpanded;
    current?.(false);
    current = expand ? setExpanded : undefined;
    if (expand) setExpanded(true);
  };
  item.replaceWith(button, panel);
});
