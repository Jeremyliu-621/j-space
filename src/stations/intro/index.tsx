import ErrorBoundary from '../../components/ErrorBoundary';
import { useLoaded } from '../../lib/hooks/useLoaded';

/**
 * The corner arenas bring three.js with them. Loading them separately keeps
 * that out of the initial bundle so the bio panel paints first.
 */
const loadStage = () => import('../../components/arena-3d/landing/ArenaStage');

function Arenas() {
  const stage = useLoaded(loadStage);
  return stage && <stage.default />;
}

const ACTIONS = [
  { label: 'conference', event: 'arena:conference' },
  { label: 'round table', event: 'arena:round_table' },
  { label: 'emoji', event: 'arena:emoji' },
  { label: 'ping pong', event: 'arena:ping_pong' },
];

export default function IntroStation() {
  const scrollNext = () => {
    document
      .querySelector('.station-win98')
      ?.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <section className="station station-intro">
      <ErrorBoundary name="arenas">
        <Arenas />
      </ErrorBoundary>

      <div className="intro-panel">
        <h1 className="intro-heading">i'm jeremy</h1>
        <p className="intro-line">comp eng @ uoft</p>
        <p className="intro-line">builder at heart</p>
        <p className="intro-line">super happy</p>

        <div className="intro-actions" role="group" aria-label="office activities">
          {ACTIONS.map(({ label, event }) => (
            <button
              key={event}
              type="button"
              className="intro-action"
              // Every ArenaView listens for these and runs its own handler.
              onClick={() => window.dispatchEvent(new CustomEvent(event))}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <a
        className="intro-archive"
        href="#win98"
        onClick={(e) => {
          e.preventDefault();
          scrollNext();
        }}
      >
        archive
      </a>
    </section>
  );
}
