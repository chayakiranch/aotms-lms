const coursePriceFormatter = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });

function decorateCourseCard(card) {
  card.classList.add('course-list-card');
  const badge = card.querySelector('.course-type');
  const metadata = document.createElement('div');
  metadata.className = 'course-card-meta';
  badge.before(metadata);
  metadata.append(badge);

  const amount = Number(card.dataset.price);
  if (amount > 0 || card.dataset.access === 'paid') {
    const price = document.createElement('span');
    price.className = 'course-price-label';
    price.textContent = Number.isFinite(amount) && amount > 0 ? coursePriceFormatter.format(amount) : 'Price pending';
    metadata.append(price);
  }

  const rating = document.createElement('span');
  rating.className = 'course-card-rating';
  const star = document.createElement('span');
  star.setAttribute('aria-hidden', 'true');
  star.textContent = '★';
  const score = Number(card.dataset.rating);
  const label = score > 0 && score <= 5 ? `${score.toFixed(1)} out of 5` : 'Not yet rated';
  rating.append(star, document.createTextNode(label));
  metadata.append(rating);
}
