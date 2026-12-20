// Curated destinations. Coordinates are approximate (good to ~100 m); budgets are rough
// per-person-per-day estimates for mid-range travel, shown to users as "approx."
// indoor=true means the place still works in rain (used by Disruption Mode).

const P = (name, lat, lng, duration_min = 90, indoor = false, category = 'sight') => ({ name, lat, lng, duration_min, indoor, category });

export const DESTINATIONS = [
  {
    slug: 'jaipur', name: 'Jaipur', region: 'Rajasthan', country: 'India', lat: 26.9124, lng: 75.7873,
    tags: ['Heritage', 'Food'], interests: ['museums', 'shopping', 'food'],
    tagline: 'Pink City palaces, forts and bazaars',
    about: 'Rajasthan\'s capital packs hilltop forts, royal palaces and colourful bazaars into a compact old city. Mornings at Amer Fort and evenings in the markets make an easy, rewarding long weekend.',
    bestTime: 'Oct to Mar', days: 3, budget: [2500, 5000], currency: 'INR',
    places: [
      P('Amer Fort', 26.9855, 75.8513, 150), P('Hawa Mahal', 26.9239, 75.8267, 45),
      P('City Palace', 26.9258, 75.8237, 120, true, 'museum'), P('Jantar Mantar', 26.9248, 75.8246, 60),
      P('Albert Hall Museum', 26.9116, 75.8195, 90, true, 'museum'), P('Nahargarh Fort', 26.9373, 75.8155, 120),
      P('Jal Mahal', 26.9535, 75.8462, 30), P('Johari Bazaar', 26.9220, 75.8270, 90, false, 'shopping'),
    ],
  },
  {
    slug: 'goa', name: 'Goa', region: 'Goa', country: 'India', lat: 15.4909, lng: 73.8278,
    tags: ['Beach', 'Nightlife'], interests: ['beach', 'nightlife', 'food'],
    tagline: 'Beaches, old churches and long lunches',
    about: 'North Goa brings busy beaches and night markets; South Goa is quieter coves and palm-lined sand. Old Goa\'s Portuguese churches and Panaji\'s Latin Quarter fill a rainy afternoon.',
    bestTime: 'Nov to Feb', days: 4, budget: [3000, 6000], currency: 'INR',
    places: [
      P('Baga Beach', 15.5553, 73.7517, 150, false, 'beach'), P('Fort Aguada', 15.4925, 73.7737, 60),
      P('Basilica of Bom Jesus', 15.5009, 73.9116, 45, true, 'church'), P('Se Cathedral', 15.5039, 73.9124, 40, true, 'church'),
      P('Fontainhas Latin Quarter', 15.4989, 73.8318, 90), P('Anjuna Flea Market', 15.5733, 73.7400, 120, false, 'shopping'),
      P('Palolem Beach', 15.0100, 74.0232, 180, false, 'beach'), P('Goa State Museum', 15.4960, 73.8290, 60, true, 'museum'),
    ],
  },
  {
    slug: 'kerala', name: 'Kerala', region: 'Kochi & Alleppey', country: 'India', lat: 9.9312, lng: 76.2673,
    tags: ['Nature', 'Heritage'], interests: ['food', 'museums'],
    tagline: 'Backwater houseboats and spice-route towns',
    about: 'Start in Fort Kochi\'s spice-trade lanes and Chinese fishing nets, then drift through Alleppey\'s backwaters on a houseboat. Add Munnar if you want cool tea-country hills.',
    bestTime: 'Sep to Mar', days: 5, budget: [3000, 6500], currency: 'INR',
    places: [
      P('Chinese Fishing Nets, Fort Kochi', 9.9683, 76.2425, 45), P('Mattancherry Palace', 9.9585, 76.2593, 60, true, 'museum'),
      P('Paradesi Synagogue', 9.9573, 76.2595, 40, true), P('Kerala Folklore Museum', 9.9440, 76.3120, 75, true, 'museum'),
      P('Alleppey Backwaters Houseboat', 9.4981, 76.3388, 240), P('Marari Beach', 9.6000, 76.2980, 120, false, 'beach'),
      P('Kathakali show, Kerala Kathakali Centre', 9.9640, 76.2420, 90, true, 'show'),
    ],
  },
  {
    slug: 'ladakh', name: 'Ladakh', region: 'Leh', country: 'India', lat: 34.1526, lng: 77.5771,
    tags: ['Mountains', 'Adventure'], interests: ['hiking', 'snow'],
    tagline: 'High passes, blue lakes and monasteries',
    about: 'A high-altitude desert of monasteries, prayer flags and impossibly blue lakes. Spend your first two days in Leh acclimatising before heading for Khardung La or Pangong Tso.',
    bestTime: 'May to Sep', days: 6, budget: [3500, 7000], currency: 'INR',
    places: [
      P('Leh Palace', 34.1658, 77.5848, 60, true), P('Shanti Stupa', 34.1735, 77.5713, 45),
      P('Thiksey Monastery', 34.0559, 77.6669, 90, true, 'monastery'), P('Hemis Monastery', 33.9116, 77.7034, 90, true, 'monastery'),
      P('Hall of Fame Museum', 34.1385, 77.5516, 60, true, 'museum'), P('Magnetic Hill', 34.1663, 77.3611, 20),
      P('Khardung La', 34.2787, 77.6047, 45), P('Pangong Tso', 33.7595, 78.6674, 180, false, 'lake'),
    ],
  },
  {
    slug: 'udaipur', name: 'Udaipur', region: 'Rajasthan', country: 'India', lat: 24.5854, lng: 73.7125,
    tags: ['Heritage', 'Romantic'], interests: ['museums', 'food'],
    tagline: 'Lake palaces and sunset boat rides',
    about: 'The City of Lakes is Rajasthan at its most romantic: whitewashed palaces rising from Lake Pichola, rooftop dinners and folk-dance evenings at Bagore ki Haveli.',
    bestTime: 'Sep to Mar', days: 3, budget: [3000, 6000], currency: 'INR',
    places: [
      P('City Palace', 24.5764, 73.6835, 150, true, 'museum'), P('Lake Pichola boat ride', 24.5720, 73.6790, 60, false, 'lake'),
      P('Jagdish Temple', 24.5795, 73.6838, 30, true, 'temple'), P('Bagore ki Haveli', 24.5800, 73.6820, 90, true, 'show'),
      P('Saheliyon ki Bari', 24.6036, 73.6866, 45), P('Fateh Sagar Lake', 24.6000, 73.6770, 60, false, 'lake'),
      P('Monsoon Palace (Sajjangarh)', 24.5930, 73.6372, 75),
    ],
  },
  {
    slug: 'andaman', name: 'Andaman Islands', region: 'Port Blair & Havelock', country: 'India', lat: 11.6234, lng: 92.7265,
    tags: ['Beach', 'Adventure'], interests: ['beach'],
    tagline: 'Turquoise water and white-sand beaches',
    about: 'Some of India\'s clearest water. Combine Port Blair\'s history with Havelock (Swaraj Dweep) beaches, snorkelling and sunsets at Radhanagar.',
    bestTime: 'Nov to Apr', days: 5, budget: [4500, 9000], currency: 'INR',
    places: [
      P('Cellular Jail', 11.6738, 92.7477, 90, true, 'museum'), P('Ross Island', 11.6770, 92.7630, 120),
      P('Corbyn\'s Cove', 11.6460, 92.7470, 90, false, 'beach'), P('Samudrika Naval Marine Museum', 11.6680, 92.7400, 60, true, 'museum'),
      P('Radhanagar Beach', 11.9846, 92.9510, 180, false, 'beach'), P('Elephant Beach snorkelling', 12.0247, 92.9790, 180, false, 'beach'),
      P('Kala Patthar Beach', 12.0450, 93.0040, 90, false, 'beach'),
    ],
  },
  {
    slug: 'rishikesh', name: 'Rishikesh', region: 'Uttarakhand', country: 'India', lat: 30.0869, lng: 78.2676,
    tags: ['Spiritual', 'Adventure'], interests: ['hiking', 'temple'],
    tagline: 'Ganga aarti, yoga and river rafting',
    about: 'Yoga capital by the Ganga, with suspension bridges, ashrams and a riverside evening aarti. Upstream, Shivpuri has some of India\'s best white-water rafting.',
    bestTime: 'Sep to Nov, Feb to May', days: 3, budget: [2000, 4500], currency: 'INR',
    places: [
      P('Ram Jhula', 30.1240, 78.3150, 30), P('Laxman Jhula area', 30.1260, 78.3290, 60),
      P('Parmarth Niketan Ganga Aarti', 30.1210, 78.3130, 75, false, 'temple'), P('Beatles Ashram', 30.1180, 78.3170, 75),
      P('Triveni Ghat', 30.1030, 78.2970, 45), P('Neer Garh Waterfall', 30.1340, 78.3480, 90),
      P('Shivpuri river rafting', 30.1400, 78.3900, 180), P('Yoga class at an ashram', 30.1220, 78.3140, 90, true, 'wellness'),
    ],
  },
  {
    slug: 'manali', name: 'Manali', region: 'Himachal Pradesh', country: 'India', lat: 32.2432, lng: 77.1892,
    tags: ['Mountains', 'Adventure'], interests: ['hiking', 'snow'],
    tagline: 'Snow valleys, cedar forests and cafés',
    about: 'Pine-forested valleys, old wooden temples and Old Manali\'s cafés. Solang Valley has snow and paragliding; Vashisht\'s hot springs are perfect after a cold day out.',
    bestTime: 'Oct to Jun', days: 4, budget: [2500, 5500], currency: 'INR',
    places: [
      P('Hadimba Temple', 32.2484, 77.1806, 45, false, 'temple'), P('Old Manali', 32.2551, 77.1834, 120),
      P('Solang Valley', 32.3166, 77.1576, 240), P('Vashisht hot springs', 32.2650, 77.1890, 60),
      P('Manu Temple', 32.2560, 77.1830, 30, true, 'temple'), P('Jogini Falls trek', 32.2780, 77.1920, 150),
      P('Mall Road', 32.2420, 77.1890, 90, false, 'shopping'), P('Museum of Himachal Culture', 32.2450, 77.1840, 45, true, 'museum'),
    ],
  },
  {
    slug: 'varanasi', name: 'Varanasi', region: 'Uttar Pradesh', country: 'India', lat: 25.3176, lng: 82.9739,
    tags: ['Spiritual', 'Heritage'], interests: ['temple', 'food'],
    tagline: 'Sunrise boats and the evening aarti',
    about: 'One of the world\'s oldest living cities. Take a sunrise boat past the ghats, wander the lanes for street food, and watch the Ganga aarti at Dashashwamedh Ghat.',
    bestTime: 'Oct to Mar', days: 3, budget: [2000, 4000], currency: 'INR',
    places: [
      P('Sunrise boat ride from Assi Ghat', 25.2880, 83.0060, 90), P('Dashashwamedh Ghat Ganga Aarti', 25.3070, 83.0104, 75, false, 'temple'),
      P('Kashi Vishwanath Temple', 25.3109, 83.0107, 60, true, 'temple'), P('Manikarnika Ghat', 25.3109, 83.0140, 30),
      P('Sarnath', 25.3811, 83.0225, 150), P('Bharat Kala Bhavan Museum, BHU', 25.2690, 82.9900, 75, true, 'museum'),
      P('Ramnagar Fort', 25.2690, 83.0230, 75, true),
    ],
  },
  {
    slug: 'dubai', name: 'Dubai', region: 'UAE', country: 'United Arab Emirates', lat: 25.2048, lng: 55.2708,
    tags: ['International', 'City'], interests: ['shopping', 'nightlife'],
    tagline: 'Skyscrapers, souks and desert dunes',
    about: 'Record-breaking towers and mega-malls next to old-town souks and a wide desert. Most sights are indoors and air-conditioned, which makes it easy in any weather.',
    bestTime: 'Nov to Mar', days: 4, budget: [9000, 20000], currency: 'INR',
    places: [
      P('Burj Khalifa At the Top', 25.1972, 55.2744, 90, true), P('The Dubai Mall', 25.1985, 55.2796, 150, true, 'shopping'),
      P('Museum of the Future', 25.2192, 55.2820, 90, true, 'museum'), P('Al Fahidi Historical District', 25.2637, 55.2996, 75),
      P('Gold Souk', 25.2697, 55.2963, 60, false, 'shopping'), P('Dubai Marina walk', 25.0805, 55.1403, 90),
      P('Palm Jumeirah & Atlantis', 25.1304, 55.1171, 120), P('Jumeirah Public Beach', 25.2000, 55.2300, 120, false, 'beach'),
    ],
  },
  {
    slug: 'singapore', name: 'Singapore', region: 'Singapore', country: 'Singapore', lat: 1.3521, lng: 103.8198,
    tags: ['International', 'City', 'Food'], interests: ['food', 'museums', 'shopping'],
    tagline: 'Garden city, hawker food and skylines',
    about: 'Compact, spotless and easy to get around. Pair Gardens by the Bay and the Marina skyline with hawker-centre meals in Chinatown and Little India.',
    bestTime: 'Feb to Apr', days: 4, budget: [9000, 18000], currency: 'INR',
    places: [
      P('Gardens by the Bay', 1.2816, 103.8636, 150), P('Marina Bay Sands SkyPark', 1.2834, 103.8607, 60, true),
      P('ArtScience Museum', 1.2863, 103.8593, 90, true, 'museum'), P('Merlion Park', 1.2868, 103.8545, 30),
      P('Chinatown & Maxwell Food Centre', 1.2836, 103.8443, 120, false, 'food'), P('Little India', 1.3066, 103.8518, 90),
      P('National Museum of Singapore', 1.2966, 103.8485, 120, true, 'museum'), P('Sentosa Island', 1.2494, 103.8303, 240),
      P('Singapore Zoo', 1.4043, 103.7930, 240),
    ],
  },
  {
    slug: 'bali', name: 'Bali', region: 'Ubud & South Bali', country: 'Indonesia', lat: -8.5069, lng: 115.2625,
    tags: ['International', 'Beach', 'Nature'], interests: ['beach', 'temple', 'hiking'],
    tagline: 'Rice terraces, temples and surf beaches',
    about: 'Base yourself in Ubud for rice terraces, water temples and the monkey forest, then head south for clifftop Uluwatu and Seminyak\'s beach sunsets.',
    bestTime: 'Apr to Oct', days: 6, budget: [5000, 11000], currency: 'INR',
    places: [
      P('Tegallalang Rice Terraces', -8.4313, 115.2793, 90), P('Sacred Monkey Forest', -8.5188, 115.2585, 75),
      P('Ubud Palace', -8.5069, 115.2625, 40, true), P('Ubud Art Market', -8.5070, 115.2630, 60, false, 'shopping'),
      P('Tirta Empul Temple', -8.4155, 115.3153, 75, false, 'temple'), P('Mount Batur sunrise trek', -8.2420, 115.3750, 300),
      P('Tanah Lot Temple', -8.6212, 115.0868, 75, false, 'temple'), P('Uluwatu Temple & Kecak dance', -8.8291, 115.0849, 120, false, 'temple'),
      P('Seminyak Beach', -8.6913, 115.1569, 150, false, 'beach'),
    ],
  },
];

export const bySlug = Object.fromEntries(DESTINATIONS.map((d) => [d.slug, d]));

/** Best-effort match from a free-text destination (e.g. a trip's) to a curated one. */
export function matchDestination(text = '') {
  const t = text.toLowerCase();
  return DESTINATIONS.find((d) => t.includes(d.name.toLowerCase()) || t.includes(d.slug)) ?? null;
}

export const img = (slug, size = 'lg') => `/img/${bySlug[slug] ? slug : 'hero'}${size === 'sm' ? '-sm' : ''}.jpg`;

export const inr = (n) => `₹${Number(n).toLocaleString('en-IN')}`;
