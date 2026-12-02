const filters = document.querySelector('.catalogue-filters');
const grid = document.querySelector('#courseGrid');
const cards = [...grid.children];
const empty = document.querySelector('.catalogue-empty');

cards.forEach(decorateCourseCard);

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
  if (price) {
    ordered.sort((a, b) => {
      const first = Number(a.dataset.price);
      const second = Number(b.dataset.price);
      if (!Number.isFinite(first) || !Number.isFinite(second)) {
        return Number(!Number.isFinite(first)) - Number(!Number.isFinite(second));
      }
      return (first - second) * (price === 'low' ? 1 : -1);
    });
  }

  let count = 0;
  for (const card of ordered) {
    const matches = card.textContent.toLowerCase().includes(search)
      && (!category || card.dataset.category === category)
      && (!level || card.dataset.level === level)
      && (!access || access === (card.dataset.access || (Number(card.dataset.price) ? 'paid' : 'free')));
    card.hidden = !matches;
    if (matches) count++;
  }
  grid.append(...ordered);
  empty.textContent = count ? '' : 'No courses match your filters.';
}

filters.addEventListener('input', updateCatalogue);
filters.addEventListener('submit', event => event.preventDefault());
updateCatalogue();
