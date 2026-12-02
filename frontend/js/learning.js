(() => {
  const params = new URLSearchParams(location.search);
  const slug = params.get('course');
  if (courseDetails.has(slug)) {
    location.replace('learning-page-2.html?course=' + encodeURIComponent(slug) + (params.get('preview') === '1' ? '&preview=1' : ''));
  }
})();
