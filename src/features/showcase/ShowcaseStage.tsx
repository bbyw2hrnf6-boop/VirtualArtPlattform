import { useCallback, useEffect, useReducer, useRef, useState, type ReactNode, type RefObject } from 'react';
import { VisitorControls } from '../gallery/VisitorControls';
import { IDLE_VISITOR_TOUR } from '../gallery/visitorTourState';
import type ObsidianScene from './ObsidianScene';
import type { ObsidianControls, ObsidianMode } from './ObsidianScene';
import { FlightControls } from './FlightControls';
import { ShowcaseActions } from './ShowcaseActions';
import { afterProgressPaint, loadingPhase, showcaseLoad } from './showcaseLoad';
import { useReducedMotion } from './useReducedMotion';
import '../../styles/visitorControls.css';
import './obsidian.css';

type StageProps = {
  id: 'forest-fold-house' | 'obsidian' | 'sculpture-pavilion';
  title: string;
  rooms: { id: string; name: string }[];
  controls: RefObject<ObsidianControls | null>;
  poster: string;
  alt: string;
  children: ReactNode;
  lighting?: ReactNode;
  artworkCount?: number;
  onArtwork?: (id: string) => void;
};

const noArtwork = () => {};

export function ShowcaseStage({ id, title, rooms, controls, poster, alt, children, lighting, artworkCount, onArtwork = noArtwork }: StageProps) {
  const house = id === 'forest-fold-house';
  const collection = house ? 'forest-rooms' : 'obsidian-collection';
  const flightDuration = house ? 38 : id === 'sculpture-pavilion' ? 28 : 26;
  const stage = useRef<HTMLElement>(null);
  const [Scene, setScene] = useState<typeof ObsidianScene | null>(null);
  const [status, dispatch] = useReducer(showcaseLoad, 'idle');
  const [room, setRoom] = useState(0);
  const [mode, setMode] = useState<ObsidianMode>('walk');
  const [tour, setTour] = useState(IDLE_VISITOR_TOUR);
  const [flight, setFlight] = useState(IDLE_VISITOR_TOUR);
  const [startInFlight, setStartInFlight] = useState(false);
  const reduced = useReducedMotion();
  const saver = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
  const ready = useCallback(() => dispatch('warmed'), []);
  const failed = useCallback(() => { setScene(null); dispatch('error'); }, []);
  const enter = async () => {
    // Keep the warm-up choice stable for this visit. A later OS preference
    // change must not recreate WebGL or download the scene again.
    setStartInFlight(!reduced);
    setRoom(0);
    setMode('walk');
    setTour(IDLE_VISITOR_TOUR);
    setFlight(IDLE_VISITOR_TOUR);
    dispatch('start');
    // Keep the 3D code behind the same explicit action as the model. A failed
    // chunk download also leaves the visitor on the poster with a retry.
    try {
      const module = await (house ? import('./ForestScene') : id === 'sculpture-pavilion' ? import('./SculptureScene') : import('./ObsidianScene'));
      setScene(() => module.default);
    } catch { failed(); }
  };
  useEffect(() => {
    if (status !== 100) return;
    let frame = 0;
    const cancel = afterProgressPaint(() => {
      if (!startInFlight) return dispatch('reveal');
      controls.current?.flight('start');
      // The director queues its first draw on the next animation frame.
      // Cover the Walk pose until that frame, especially the indoor hall
      // before Forest's outdoor approach.
      frame = requestAnimationFrame(() => dispatch('reveal'));
    });
    return () => { cancel(); cancelAnimationFrame(frame); };
  }, [status, controls, startInFlight]);
  const browse = () => {
    setScene(null);
    dispatch('idle');
    document.getElementById(collection)?.scrollIntoView();
  };
  const hint = typeof status === 'number' ? loadingPhase(status)
    : status === 'error' ? (house ? 'The 3D view could not load. Explore the house in the photographs below.' : 'The 3D view could not load. You can still explore every artwork below.')
    : saver ? (house ? 'Data Saver is on. Browse the photographs below, or choose to load the house.' : 'Data Saver is on. Browse the artworks below, or choose to load the 3D exhibition.')
    : reduced ? 'Explore freely on desktop or mobile.' : `${flightDuration}-second opening flight. Skip at any time.`;
  const label = house ? 'house' : 'exhibition';
  const roomNumber = (index: number) => house ? '' : String(index + 1).padStart(2, '0') + ' / ';

  return <section ref={stage} className="obsidian__stage" aria-label={title + (house ? ' preview' : ' exhibition preview')} data-flight={flight.status}>
    <ShowcaseActions id={id} title={title} target={stage} />
    {Scene && <Scene controlsRef={controls} startInFlight={startInFlight} onProgress={dispatch} onReady={ready} onError={failed}
      onRoom={setRoom} onArtwork={onArtwork} onMode={setMode} onTour={setTour} onFlight={setFlight} />}
    {status !== 'ready' ? <>
      <img className="obsidian__poster" src={poster} alt={alt} fetchPriority="high" />
      <div className="obsidian__entrance">
        {children}
        {typeof status === 'number' ?
          <div className="obsidian__progress" role="progressbar" aria-label="Loading 3D view"
            aria-valuemin={0} aria-valuemax={100} aria-valuenow={status}>
            <span><i style={{ width: status + '%' }} /></span>{status}%
          </div> :
          <button className="obsidian__enter" onClick={() => void enter()}>
            {status === 'error' ? `Try the ${label} again ↗` : `Enter the ${label} ↗`}
          </button>}
        <p className="obsidian__status" role="status">{hint}</p>
        <a href={'#' + collection} onClick={e => { e.preventDefault(); document.getElementById(collection)?.scrollIntoView(); }}>
          {house ? 'Discover the house ↓' : 'View the collection ↓'}
        </a>
      </div>
    </> : <>
      <div className="obsidian__room-label"><span>{roomNumber(room)}{title.toUpperCase()}</span><h1>{rooms[room].name}</h1></div>
      <label className="obsidian__room-picker">Room
        <select aria-label={house ? 'House room' : 'Exhibition room'} value={room} onChange={event => controls.current?.room(Number(event.target.value))}>
          {rooms.map((r, i) => <option key={r.id} value={i}>{roomNumber(i)}{r.name}</option>)}
        </select>
      </label>
      {lighting}
      <VisitorControls<ObsidianMode> mode={mode}
        modeOptions={[{value:'walk',label:'Walk',icon:'↟'}, {value:'overview',label:'Overview',icon:'◇'}]}
        onModeChange={value => controls.current?.mode(value)}
        onResetView={() => controls.current?.reset()}
        tour={tour} tourAvailable={mode === 'walk'} tourDescription={house ? 'Optional room route' : undefined}
        onStartOrSkipTour={() => controls.current?.tour(tour.status === 'idle' ? 'start' : 'stop')}
        onPauseOrResumeTour={() => controls.current?.tour('pause')}
        onStepTour={direction => controls.current?.tour(direction)}
        onOpenArtworkDirectory={house ? undefined : browse}
        artworkCount={artworkCount} artworkDirectoryId={collection} artworkDirectoryDialog={false} showHelp={false}
      />
      <FlightControls state={flight} controls={controls} duration={flightDuration} reduced={reduced} house={house}/>
      <div className="arrange-zoom obsidian__zoom" role="group" aria-label="Camera zoom">
        <button aria-label="Zoom out" onClick={() => controls.current?.zoom(-1)}>−</button>
        <button aria-label="Zoom in" onClick={() => controls.current?.zoom(1)}>+</button>
      </div>
    </>}
  </section>;
}
