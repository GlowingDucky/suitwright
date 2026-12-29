import { useEffect } from 'react';
import { decodeRecipe } from '../engine/recipe';
import { tall, useApp } from '../store';
import { AiPage } from './Ai';
import { Figure } from './Figure';
import { Sculpt } from './Sculpt';
import { BodyPage } from './BodyPage';
import { Icon, type IconId } from './bits';
import { Create, Files } from './Create';
import { Discover } from './Discover';
import { Print } from './Print';
import { go, useRoute } from './route';
import { Settings } from './Settings';
import { Shops } from './Shops';
import { Studio, type TabId } from './Studio';
import { SuitPage } from './Suit';

const NAV: [string, string, IconId][] = [['discover', 'Discover', 'discover'], ['create', 'Create', 'forge'], ['body', 'Body', 'body'], ['studio', 'Studio', 'studio'], ['print', 'Print', 'print'], ['shops', 'Print shops', 'shops']];

export function App() {
  const route = useRoute(), toast = useApp((s) => s.toast), body = useApp((s) => s.body()), units = useApp((s) => s.units), open = useApp((s) => s.open), say = useApp((s) => s.say), [page, ...rest] = route.split('-'), arg = rest.join('-');
  useEffect(() => { if (page !== 'r') return; const r = decodeRecipe(route); if (r) { open(r); say(`${r.name} opened and fitted to you`); go('studio'); } else { say('This link is not complete. Ask for a new one.'); go('discover'); } }, [route]);
  const view = page === 'suit' || page === 'create' ? route : page; useEffect(() => { scrollTo({ top: 0 }); }, [view]);
  useEffect(() => { document.title = page === 'discover' ? 'Suitwright' : `${NAV.find((n) => n[0] === page)?.[1] ?? 'Suit'} | Suitwright`; }, [page]);
  return (
    <>
      <header className="top"><a className="brand" href="#discover"><svg viewBox="0 0 32 32" width="30" height="30" aria-hidden="true"><path d="M5 6l7-2 4 3 4-3 7 2-1.500 9c0 6-4.500 10-9.500 13C11 25 6.500 21 6.500 15z" fill="var(--tape)" /><path d="M16 7v21M6.500 15h19" stroke="var(--mat-2)" strokeWidth="1.600" strokeDasharray="2.500 2" /></svg>Suitwright</a>
        <nav aria-label="Main">{NAV.map(([id, label, icon]) => <a key={id} href={`#${id}`} aria-current={page === id || (id === 'discover' && page === 'suit') ? 'page' : undefined}><Icon n={icon} /><span>{id === 'shops' ? <><i className="wide">Print </i>shops</> : label}</span></a>)}</nav>
        <a className="me" href="#body" aria-label={`Fitted to ${body.name}, ${tall(body.m.height, units)}`}><Icon n="tape" />{tall(body.m.height, units)}</a><a className="me" href="#workshop" aria-label="My suits and settings"><Icon n="gear" /></a></header>
      <main key={view}>
        {page === 'create' ? arg === 'files' ? <Files /> : arg === 'ai' ? <AiPage /> : arg === 'sculpt' ? <Sculpt /> : arg === 'figure' ? <Figure /> : <Create /> : page === 'body' ? <BodyPage /> : page === 'studio' ? <Studio tab={(['shape', 'draw', 'fit', 'colour', 'straps', 'cut', 'move', 'check'].includes(arg) ? arg : 'shape') as TabId} /> : page === 'print' ? <Print /> : page === 'shops' ? <Shops /> : page === 'workshop' ? <Settings /> : page === 'suit' ? <SuitPage id={arg} /> : <Discover />}
      </main>
      {(['discover', 'print', 'shops', 'workshop'].includes(page) || route === 'create') && <footer className="foot"><div className="wrap"><p><b>Suitwright</b> makes costumes, not protection. Printed armour does not stop anything harder than a hug.</p><p>Make your own characters. If you build someone else's design, ask them and give credit.</p></div></footer>}
      <div className="toast" role="status" aria-live="polite">{toast && <span key={toast.n} className="tape">{toast.text}</span>}</div>
    </>
  );
}
