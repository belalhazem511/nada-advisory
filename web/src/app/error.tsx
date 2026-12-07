'use client';

export default function Error({reset}:{error:Error&{digest?:string};reset:()=>void}) {
  return (
    <main className="wrap ed">
      <section className="v4-section-title">
        <span className="eyebrow">Something went wrong</span>
        <h2>We could not load this page.</h2>
        <p>Please try again in a moment.</p>
        <button className="button" onClick={() => reset()}>Try again</button>
      </section>
    </main>
  );
}
