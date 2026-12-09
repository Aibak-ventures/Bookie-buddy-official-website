// Home meta (title, OG tags, favicon → /home/images/logo.png) lives statically in
// index.html so crawlers see it without JS. No usePageMeta here — overriding the
// favicon at runtime previously left the tab icon blank.
const Home = () => (
  <iframe
    src="/home/index.html"
    title="BookieBuddy — Rental Management Software"
    style={{ width: '100%', height: '100vh', border: 'none', display: 'block' }}
  />
);

export default Home;
