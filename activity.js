// The Activity section: the latest changes of the checks, and the tasks run from this page.
import {append, byId, element, replaceContent} from './dom.js';
import {snapshot} from './feed.js';
import {relativeTime, titleCase} from './format.js';
import {light, lookOf, observedTime} from './parts.js';
import {taskLog} from './tasks.js';

const MOST_EVENTS = 100;

export function renderActivity(now) {
  const events = [...(snapshot?.events || [])]
    .sort((a, b) => (b.sequence || 0) - (a.sequence || 0))
    .slice(0, MOST_EVENTS);
  byId('event-count').textContent = `${events.length} recent check changes`;

  const noEvents = element('li', 'empty-state', snapshot ? 'No check changes yet.' : 'Not reported yet.');
  replaceContent('event-list', events.length > 0 ? events.map(event => eventRow(event, now)) : noEvents);

  const noTasks = element('li', 'empty-state', 'No tasks run from this page yet.');
  replaceContent('task-log', taskLog.length > 0 ? taskLog.map(entry => taskRow(entry, now)) : noTasks);
}

function eventRow(event, now) {
  const source = event.check_id || 'Platform';
  const meta = event.state ? `${source}: ${titleCase(event.state)}` : source;
  return append(element('li', 'event'),
    light(lookOf(event.state)),
    append(element('div', 'event-content'),
      element('p', 'event-message', event.message),
      element('p', 'label event-meta', meta)),
    append(element('span', 'label'), observedTime(event.at, now)));
}

function taskRow(entry, now) {
  const isDone = entry.phase === 'done';
  return append(element('li', 'event'),
    light(isDone ? 'on' : 'warn'),
    append(element('div', 'event-content'),
      element('p', 'event-message', `${entry.label} on ${entry.who}`),
      element('p', `event-meta${isDone ? '' : ' problem'}`, entry.message)),
    element('span', 'label', relativeTime(new Date(entry.at).toISOString(), now)));
}
