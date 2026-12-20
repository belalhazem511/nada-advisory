import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="ed ed-not-found">
      <section className="wrap ed-not-found-inner" aria-labelledby="not-found-heading">
        <span className="eyebrow">404 / Page not found</span>
        <h1 id="not-found-heading">This room could not be found.</h1>
        <p>The page you are looking for may have moved or no longer exists.</p>
        <Link href="/" className="button">
          Return home <span aria-hidden="true">↗</span>
        </Link>
      </section>
    </main>
  );
}
