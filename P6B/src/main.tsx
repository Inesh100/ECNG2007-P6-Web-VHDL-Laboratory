import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App, { loadServiceConfig, welcomeSeen } from './App';
import type { ServiceConfig } from './components/ServiceSettings';
import { parseLaunchParam } from './launch/launch';
import { P5_DEFAULT_URL } from './service/p5aMapping';
import { FixtureWorkspace } from './workspace/fixtureWorkspace';
import { hasSharedWorkspace, SharedWorkspace } from './workspace/sharedWorkspace';
import './styles.css';

const params = new URLSearchParams(window.location.search);

// Workspace seam: the real P6A editor if present, otherwise the fixture test double.
const fixture = new FixtureWorkspace();
const workspace = hasSharedWorkspace() ? new SharedWorkspace(fixture.getSnapshot()) : fixture;

// Service:
//   ?service=p5a[&p5a=<url>]  Group 5's P5A GHDL service (default http://127.0.0.1:8000)
//   ?service=embedded         the in-browser simulator
//   ?service=<url>            an HTTP endpoint speaking P6B's working contract
//   otherwise                 the remembered choice, or the in-browser simulator
const saved = loadServiceConfig();
const serviceParam = params.get('service');
const initialService: ServiceConfig =
  serviceParam === 'p5a'
    ? { mode: 'p5a', url: params.get('p5a') ?? P5_DEFAULT_URL, fault: 'none' }
    : serviceParam === 'embedded'
      ? { mode: 'embedded', url: saved.url ?? 'http://localhost:8787', fault: 'none' }
      : {
          mode: serviceParam ? 'http' : saved.mode ?? 'embedded',
          url: serviceParam ?? saved.url ?? 'http://localhost:8787',
          fault: 'none',
        };

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App
      workspace={workspace}
      initialService={initialService}
      launch={parseLaunchParam(window.location.search)}
      initialCaseId={params.get('case') ?? undefined}
      autorun={params.get('autorun') === '1'}
      openWaveform={params.get('openWaveform') === '1'}
      showWelcome={!welcomeSeen() && !params.has('launch') && params.get('autorun') !== '1'}
    />
  </StrictMode>,
);
