// Setup used by every other scenario: Asha (owner) plans a trip from the planner, adds Ben as
// an editor and Cara as a viewer.
export default async function (t) {
  const { call, ok, iso, A } = t;
  const r = await call('/trips/from-itinerary', { token: A.token, method: 'POST', body: {
    destination: { name: 'Jaipur', lat: 26.92, lng: 75.82 }, start_date: iso(3), end_date: iso(5), pace: 'balanced', travellers: 3,
    days: [
      { stops: [
        { name: 'Amber Fort', lat: 26.985, lng: 75.851, category: 'fort', indoor: false, duration_min: 120, start_time: '09:00', notes: 'Go early, before the heat.' },
        { name: 'Panna Meena ka Kund', lat: 26.987, lng: 75.854, category: 'monument', indoor: false, duration_min: 45, start_time: '11:30' },
      ] },
      { stops: [{ name: 'City Palace', lat: 26.926, lng: 75.824, category: 'palace', indoor: true, duration_min: 90, start_time: '09:00' }] },
      { stops: [] },
    ] } });
  ok(r.status === 201 && r.data.trip?.id, 'trip saved from a planned itinerary', r.data);
  t.trip = r.data.trip;
  t.T = `/trips/${t.trip.id}`;
  await call(`${t.T}/members`, { token: A.token, method: 'POST', body: { email: t.email('Ben'), role: 'editor' } });
  await call(`${t.T}/members`, { token: A.token, method: 'POST', body: { email: t.email('Cara'), role: 'viewer' } });
  const d = (await call(t.T, { token: A.token })).data;
  t.id = Object.fromEntries(d.members.map((m) => [m.name, m.id]));
  ok(d.members.length === 3, 'three people on the trip', d.members.map((m) => `${m.name}:${m.role}`));
  t.stops = d.stops;
  ok(d.stops.find((s) => s.name === 'Amber Fort')?.notes === 'Go early, before the heat.', "planner's tip saved as the stop's note");
}
