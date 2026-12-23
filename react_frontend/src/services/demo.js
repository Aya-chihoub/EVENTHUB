// A demo document never selects the authenticated API, even when another tab
// is signed in. BrowserRouter keeps every in-app link under /demo.
export const guestMode = /^\/demo(?:\/|$)/i.test(globalThis.location?.pathname || '');
const key = 'eventhub:guest:v1';

function seed() {
  const people = ['Lina Costa', 'Noah Martin', 'Sam Ali', 'Maya Chen', 'Alex Reed', 'Nora Silva', 'Eli Laurent', 'Zoe Park'];
  const participants = people.map((name, i) => {
    const [first_name, last_name] = name.split(' ');
    return { id: i + 1, first_name, last_name, email: first_name.toLowerCase() + '@example.com', phone: '', bio: '' };
  });
  const date = (offset, hour) => {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    d.setHours(hour, 0, 0, 0);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  };
  const events = [
    ['Applied AI Workshop', 'Studio A · Paris', 4, 'published', 5, 'Build a small search assistant and evaluate its answers.'],
    ['Design Systems Lab', 'Atelier 3 · Paris', 9, 'published', 3, 'Compare accessible navigation patterns in small teams.'],
    ['Open Source Night', 'Online', 15, 'published', 30, 'Bring a project and meet potential contributors.'],
    ['Data Science Career Panel', 'Auditorium · Paris', 21, 'draft', 60, 'An evening with data engineers and analysts.'],
    ['Community Hack Day', 'Campus Nord', -8, 'completed', 12, 'A day of prototyping tools for local associations.'],
  ].map(([title, location, days, status, max_participants, description], i) => ({
    id: i + 1, title, location, status, max_participants, description,
    start_date: date(days, 14), end_date: date(days, 17),
  }));
  const registrations = [[1,1],[1,2],[1,3],[2,2],[2,4],[2,5],[2,6],[3,7],[3,1],[5,4],[5,8],[5,3]]
    .map(([event, participant], i) => ({ id: i + 1, event, participant }));
  return { events, participants, registrations, nextId: 13 };
}

export function createDemo(storage) {
  function restore() {
    try {
      const saved = JSON.parse(storage?.getItem(key));
      if (saved && Number.isSafeInteger(saved.nextId) &&
        ['events', 'participants', 'registrations'].every(k => Array.isArray(saved[k]))) return saved;
    } catch { /* Storage may be disabled in private browsing. */ }
    return seed();
  }
  let state = restore();
  function save() {
    try { storage?.setItem(key, JSON.stringify(state)); } catch { /* Continue in memory. */ }
  }
  function reset() {
    state = seed();
    try { storage?.removeItem(key); } catch { /* No persistent storage. */ }
  }
  const response = data => ({ data: structuredClone(data) });
  function find(collection, id) {
    const item = state[collection].find(x => x.id === Number(id));
    if (!item) throw new Error('This demo record no longer exists.');
    return item;
  }
  // Insertion order is the queue. Removing a registration or increasing
  // capacity automatically promotes the next attendee.
  function roster(event) {
    return state.registrations.filter(r => r.event === event.id).map((r, i) => ({
      ...r, status: event.max_participants && i >= event.max_participants ? 'waitlisted' : 'registered',
    }));
  }
  function eventInfo(event) {
    const list = roster(event);
    const count = list.filter(r => r.status === 'registered').length;
    return { ...event, participant_count: count, waitlist_count: list.length - count,
      is_full: Boolean(event.max_participants && count >= event.max_participants) };
  }
  const personInfo = p => ({ ...p, full_name: p.first_name + ' ' + p.last_name });
  function saveEvent(data, id) {
    const title = data.title.trim();
    const limit = data.max_participants ? Number(data.max_participants) : null;
    if (!title) throw new Error('Enter an event title.');
    if (!(Date.parse(data.end_date) > Date.parse(data.start_date))) throw new Error('End must be after start.');
    if (limit !== null && (!Number.isSafeInteger(limit) || limit < 1)) throw new Error('Capacity must be a positive whole number.');
    const event = { ...data, title, max_participants: limit, id: id == null ? state.nextId++ : find('events',id).id };
    if (id == null) state.events.unshift(event);
    else Object.assign(find('events',id),event);
    save();
    return response(eventInfo(event));
  }
  function savePerson(data, id) {
    const email = data.email.trim().toLowerCase();
    if (!data.first_name.trim() || !data.last_name.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      throw new Error('Enter a first name, last name and valid email.');
    if (state.participants.some(p => p.email === email && p.id !== Number(id)))
      throw new Error('A participant already uses this email.');
    const person = { ...data, email, id: id == null ? state.nextId++ : find('participants',id).id };
    if (id == null) state.participants.unshift(person);
    else Object.assign(find('participants',id),person);
    save();
    return response(personInfo(person));
  }
  function remove(collection, id, relation) {
    state[collection] = state[collection].filter(x => x.id !== Number(id));
    if (relation) state.registrations = state.registrations.filter(r => r[relation] !== Number(id));
    save();
    return response(null);
  }
  return {
    reset,
    eventsService: {
      async getAll(filters = {}) {
        return response(state.events.filter(e => {
          const day = e.start_date.slice(0,10);
          return (!filters.status || filters.status === e.status) &&
            (!filters.start_date_after || day >= filters.start_date_after) &&
            (!filters.start_date_before || day <= filters.start_date_before);
        }).map(eventInfo));
      },
      getById: async id => response(eventInfo(find('events',id))),
      getParticipants: async id => response(roster(find('events',id)).map(r => ({
        ...personInfo(find('participants', r.participant)), registration_status: r.status,
      }))),
      create: async data => saveEvent(data),
      update: async (id,data) => saveEvent(data,id),
      delete: async id => remove('events',id,'event'),
    },
    participantsService: {
      getAll: async () => response(state.participants.map(personInfo)),
      getById: async id => response(personInfo(find('participants',id))),
      create: async data => savePerson(data),
      update: async (id,data) => savePerson(data,id),
      delete: async id => remove('participants',id,'participant'),
    },
    registrationsService: {
      getAll: async () => response(state.events.flatMap(roster)),
      async create(data) {
        const event = find('events',data.event);
        const participant = find('participants',data.participant).id;
        if (event.status !== 'published') throw new Error('Registration requires a published event.');
        if (roster(event).some(r => r.participant === participant)) throw new Error('Already registered.');
        state.registrations.push({ id: state.nextId++, event: event.id, participant });
        save();
        return response(roster(event).at(-1));
      },
      delete: async id => remove('registrations',id),
    },
  };
}

function tabStorage() {
  try { return window.sessionStorage; } catch { return null; }
}
export const demo = guestMode ? createDemo(tabStorage()) : null;
