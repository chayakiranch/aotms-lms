const filters = document.querySelector('.catalogue-filters');
const grid = document.querySelector('#courseGrid');
const cards = [...grid.children];
const empty = document.querySelector('.catalogue-empty');

for (const card of cards) {
  const amount = Number(card.dataset.price);
  if (!Number.isFinite(amount) || amount <= 0) continue;
  const price = document.createElement('span');
  price.className = 'course-price-label';
  price.textContent = `Price: ${amount.toLocaleString()}`;
  card.querySelector('.course-type').after(price);
}

function updateCatalogue() {
  const fields = filters.elements;
  const search = fields.search.value.trim().toLowerCase();
  const category = fields.category.value;
  const level = fields.difficulty.value;
  const access = fields['free-paid'].value;
  const price = fields.price.value;
  const sort = fields.sort.value;
  const ordered = [...cards];

  if (sort === 'name') ordered.sort((a, b) => a.querySelector('h2').textContent.localeCompare(b.querySelector('h2').textContent));
  if (price) ordered.sort((a, b) => (Number(a.dataset.price) - Number(b.dataset.price)) * (price === 'low' ? 1 : -1));

  let count = 0;
  for (const card of ordered) {
    const matches = card.textContent.toLowerCase().includes(search)
      && (!category || card.dataset.category === category)
      && (!level || card.dataset.level === level)
      && (!access || access === (Number(card.dataset.price) ? 'paid' : 'free'));
    card.hidden = !matches;
    if (matches) count++;
  }
  grid.append(...ordered);
  empty.textContent = count ? '' : 'No courses match your filters.';
}

filters.addEventListener('input', updateCatalogue);
filters.addEventListener('submit', event => event.preventDefault());
updateCatalogue();
