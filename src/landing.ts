// Landing page: reveal sections as they scroll into view. Without JS (or with reduced motion) everything is visible.
document.documentElement.classList.add('js');

const items = document.querySelectorAll<HTMLElement>('.mm-reveal');
if ('IntersectionObserver' in window) {
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        e.target.classList.add('is-in');
        io.unobserve(e.target);
      }
    },
    { rootMargin: '0px 0px -10% 0px' },
  );
  items.forEach((el) => io.observe(el));
} else {
  items.forEach((el) => el.classList.add('is-in'));
}
