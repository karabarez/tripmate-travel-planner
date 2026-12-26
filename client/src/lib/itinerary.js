export function itineraryText(startDate, stops) {
  const days = new Map();
  for (const stop of stops) {
    if (stop.status !== 'planned') continue;
    if (!days.has(stop.day_index)) days.set(stop.day_index, []);
    const time = stop.start_time ? stop.start_time.slice(0, 5) : 'Time TBD';
    days.get(stop.day_index).push(`${time} ${stop.name}`);
  }

  return [...days.keys()].sort((a, b) => a - b).map((day) => {
    const date = new Date(`${startDate}T00:00:00`);
    date.setDate(date.getDate() + day);
    const label = date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
    return [`Day ${day + 1} (${label})`, ...days.get(day)].join('\n');
  }).join('\n\n');
}
