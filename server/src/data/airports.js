// Major airports for search-as-you-type. [IATA, city, airport name, country code, lat, lng]
// Coordinates are approximate (used for distance / flight-time estimates only).
const RAW = [
  // India
  ['DEL', 'New Delhi', 'Indira Gandhi International', 'IN', 28.5562, 77.1000],
  ['BOM', 'Mumbai', 'Chhatrapati Shivaji Maharaj International', 'IN', 19.0896, 72.8656],
  ['BLR', 'Bengaluru', 'Kempegowda International', 'IN', 13.1986, 77.7066],
  ['MAA', 'Chennai', 'Chennai International', 'IN', 12.9941, 80.1709],
  ['CCU', 'Kolkata', 'Netaji Subhas Chandra Bose International', 'IN', 22.6547, 88.4467],
  ['HYD', 'Hyderabad', 'Rajiv Gandhi International', 'IN', 17.2403, 78.4294],
  ['COK', 'Kochi', 'Cochin International', 'IN', 10.1520, 76.4019],
  ['GOI', 'Goa', 'Dabolim', 'IN', 15.3808, 73.8314],
  ['GOX', 'Goa', 'Manohar International (Mopa)', 'IN', 15.7440, 73.8600],
  ['AMD', 'Ahmedabad', 'Sardar Vallabhbhai Patel International', 'IN', 23.0772, 72.6347],
  ['PNQ', 'Pune', 'Pune', 'IN', 18.5821, 73.9197],
  ['JAI', 'Jaipur', 'Jaipur International', 'IN', 26.8242, 75.8122],
  ['UDR', 'Udaipur', 'Maharana Pratap', 'IN', 24.6177, 73.8961],
  ['JDH', 'Jodhpur', 'Jodhpur', 'IN', 26.2511, 73.0489],
  ['IXL', 'Leh', 'Kushok Bakula Rimpochee', 'IN', 34.1359, 77.5465],
  ['SXR', 'Srinagar', 'Sheikh ul-Alam International', 'IN', 33.9871, 74.7742],
  ['IXC', 'Chandigarh', 'Shaheed Bhagat Singh International', 'IN', 30.6735, 76.7885],
  ['KUU', 'Kullu–Manali', 'Bhuntar', 'IN', 31.8767, 77.1544],
  ['DED', 'Dehradun', 'Jolly Grant (for Rishikesh)', 'IN', 30.1897, 78.1803],
  ['VNS', 'Varanasi', 'Lal Bahadur Shastri International', 'IN', 25.4524, 82.8593],
  ['LKO', 'Lucknow', 'Chaudhary Charan Singh International', 'IN', 26.7606, 80.8893],
  ['ATQ', 'Amritsar', 'Sri Guru Ram Dass Jee International', 'IN', 31.7096, 74.7973],
  ['IXZ', 'Port Blair', 'Veer Savarkar International', 'IN', 11.6412, 92.7297],
  ['TRV', 'Thiruvananthapuram', 'Trivandrum International', 'IN', 8.4821, 76.9201],
  ['CCJ', 'Kozhikode', 'Calicut International', 'IN', 11.1368, 75.9553],
  ['IXE', 'Mangaluru', 'Mangalore International', 'IN', 12.9613, 74.8901],
  ['GAU', 'Guwahati', 'Lokpriya Gopinath Bordoloi International', 'IN', 26.1061, 91.5859],
  ['IXB', 'Siliguri', 'Bagdogra (for Darjeeling)', 'IN', 26.6812, 88.3286],
  ['PAT', 'Patna', 'Jay Prakash Narayan International', 'IN', 25.5913, 85.0880],
  ['BBI', 'Bhubaneswar', 'Biju Patnaik International', 'IN', 20.2444, 85.8178],
  ['NAG', 'Nagpur', 'Dr. Babasaheb Ambedkar International', 'IN', 21.0922, 79.0472],
  ['IDR', 'Indore', 'Devi Ahilya Bai Holkar', 'IN', 22.7218, 75.8011],
  ['BHO', 'Bhopal', 'Raja Bhoj', 'IN', 23.2875, 77.3374],
  ['IXR', 'Ranchi', 'Birsa Munda', 'IN', 23.3143, 85.3217],
  ['VTZ', 'Visakhapatnam', 'Visakhapatnam', 'IN', 17.7212, 83.2245],
  ['CJB', 'Coimbatore', 'Coimbatore International', 'IN', 11.0300, 77.0434],
  ['IXM', 'Madurai', 'Madurai', 'IN', 9.8345, 78.0934],
  ['SXV', 'Salem', 'Salem', 'IN', 11.7833, 78.0656],
  ['IXA', 'Agartala', 'Maharaja Bir Bikram', 'IN', 23.8870, 91.2404],
  ['STV', 'Surat', 'Surat International', 'IN', 21.1141, 72.7418],
  ['AGR', 'Agra', 'Agra', 'IN', 27.1558, 77.9609],
  ['HBX', 'Hubballi', 'Hubli (for Hampi)', 'IN', 15.3617, 75.0849],
  // International
  ['DXB', 'Dubai', 'Dubai International', 'AE', 25.2532, 55.3657],
  ['AUH', 'Abu Dhabi', 'Zayed International', 'AE', 24.4330, 54.6511],
  ['DOH', 'Doha', 'Hamad International', 'QA', 25.2731, 51.6081],
  ['MCT', 'Muscat', 'Muscat International', 'OM', 23.5933, 58.2844],
  ['SIN', 'Singapore', 'Changi', 'SG', 1.3644, 103.9915],
  ['BKK', 'Bangkok', 'Suvarnabhumi', 'TH', 13.6900, 100.7501],
  ['DMK', 'Bangkok', 'Don Mueang', 'TH', 13.9126, 100.6068],
  ['HKT', 'Phuket', 'Phuket International', 'TH', 8.1132, 98.3169],
  ['KUL', 'Kuala Lumpur', 'Kuala Lumpur International', 'MY', 2.7456, 101.7099],
  ['DPS', 'Bali (Denpasar)', 'I Gusti Ngurah Rai International', 'ID', -8.7482, 115.1675],
  ['CGK', 'Jakarta', 'Soekarno–Hatta International', 'ID', -6.1256, 106.6559],
  ['MLE', 'Malé', 'Velana International', 'MV', 4.1918, 73.5291],
  ['CMB', 'Colombo', 'Bandaranaike International', 'LK', 7.1808, 79.8841],
  ['KTM', 'Kathmandu', 'Tribhuvan International', 'NP', 27.6966, 85.3591],
  ['DAC', 'Dhaka', 'Hazrat Shahjalal International', 'BD', 23.8433, 90.3978],
  ['HKG', 'Hong Kong', 'Hong Kong International', 'HK', 22.3080, 113.9185],
  ['NRT', 'Tokyo', 'Narita International', 'JP', 35.7720, 140.3929],
  ['HND', 'Tokyo', 'Haneda', 'JP', 35.5494, 139.7798],
  ['ICN', 'Seoul', 'Incheon International', 'KR', 37.4602, 126.4407],
  ['SGN', 'Ho Chi Minh City', 'Tan Son Nhat International', 'VN', 10.8188, 106.6519],
  ['HAN', 'Hanoi', 'Noi Bai International', 'VN', 21.2212, 105.8072],
  ['IST', 'Istanbul', 'Istanbul Airport', 'TR', 41.2753, 28.7519],
  ['LHR', 'London', 'Heathrow', 'GB', 51.4700, -0.4543],
  ['LGW', 'London', 'Gatwick', 'GB', 51.1537, -0.1821],
  ['CDG', 'Paris', 'Charles de Gaulle', 'FR', 49.0097, 2.5479],
  ['FRA', 'Frankfurt', 'Frankfurt am Main', 'DE', 50.0379, 8.5622],
  ['MUC', 'Munich', 'Munich', 'DE', 48.3537, 11.7750],
  ['AMS', 'Amsterdam', 'Schiphol', 'NL', 52.3105, 4.7683],
  ['ZRH', 'Zurich', 'Zurich', 'CH', 47.4582, 8.5555],
  ['FCO', 'Rome', 'Fiumicino', 'IT', 41.8003, 12.2389],
  ['MAD', 'Madrid', 'Adolfo Suárez Madrid–Barajas', 'ES', 40.4983, -3.5676],
  ['BCN', 'Barcelona', 'Josep Tarradellas Barcelona–El Prat', 'ES', 41.2974, 2.0833],
  ['LIS', 'Lisbon', 'Humberto Delgado', 'PT', 38.7742, -9.1342],
  ['JFK', 'New York', 'John F. Kennedy International', 'US', 40.6413, -73.7781],
  ['EWR', 'New York', 'Newark Liberty International', 'US', 40.6895, -74.1745],
  ['SFO', 'San Francisco', 'San Francisco International', 'US', 37.6213, -122.3790],
  ['LAX', 'Los Angeles', 'Los Angeles International', 'US', 33.9416, -118.4085],
  ['ORD', 'Chicago', "O'Hare International", 'US', 41.9742, -87.9073],
  ['YYZ', 'Toronto', 'Pearson International', 'CA', 43.6777, -79.6248],
  ['SYD', 'Sydney', 'Kingsford Smith', 'AU', -33.9399, 151.1753],
  ['MEL', 'Melbourne', 'Melbourne', 'AU', -37.6690, 144.8410],
  ['AKL', 'Auckland', 'Auckland', 'NZ', -37.0082, 174.7850],
  ['NBO', 'Nairobi', 'Jomo Kenyatta International', 'KE', -1.3192, 36.9278],
  ['JNB', 'Johannesburg', 'O. R. Tambo International', 'ZA', -26.1367, 28.2411],
  ['CAI', 'Cairo', 'Cairo International', 'EG', 30.1219, 31.4056],
];

export const AIRPORTS = RAW.map(([code, city, name, country, lat, lng]) => ({ code, city, name, country, lat, lng }));
export const byCode = Object.fromEntries(AIRPORTS.map((a) => [a.code, a]));

const fold = (s) => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function searchAirports(q, limit = 8) {
  const t = fold(q.trim());
  if (!t) return AIRPORTS.filter((a) => a.country === 'IN').slice(0, limit);
  const rank = (a) => {
    if (a.code.toLowerCase() === t) return 0;
    if (fold(a.city).startsWith(t)) return 1;
    const words = `${fold(a.city)} ${fold(a.name)}`.split(/[^a-z0-9]+/);
    if (words.some((w) => w.startsWith(t))) return 2;
    return 9;
  };
  return AIRPORTS.map((a) => [rank(a), a]).filter(([r]) => r < 9).sort((x, y) => x[0] - y[0]).slice(0, limit).map(([, a]) => a);
}
