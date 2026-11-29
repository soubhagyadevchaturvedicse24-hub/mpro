import { getHospitals } from '../services/api';

export const DEFAULT_HOSPITALS = [];

const CITY_COORDINATES = {
  'delhi': { lat: 28.6139, lng: 77.2090 },
  'new delhi': { lat: 28.6139, lng: 77.2090 },
  'gurugram': { lat: 28.4595, lng: 77.0266 },
  'gurgaon': { lat: 28.4595, lng: 77.0266 },
  'noida': { lat: 28.5355, lng: 77.3910 },
  'faridabad': { lat: 28.4089, lng: 77.3178 },
  'ghaziabad': { lat: 28.6692, lng: 77.4538 },
  'mumbai': { lat: 19.0760, lng: 72.8777 },
  'pune': { lat: 18.5204, lng: 73.8567 },
  'bengaluru': { lat: 12.9716, lng: 77.5946 },
  'bangalore': { lat: 12.9716, lng: 77.5946 },
  'chennai': { lat: 13.0827, lng: 80.2707 },
  'hyderabad': { lat: 17.3850, lng: 78.4867 },
  'kolkata': { lat: 22.5726, lng: 88.3639 },
  'ranchi': { lat: 23.3441, lng: 85.3096 },
  'ahmedabad': { lat: 23.0225, lng: 72.5714 },
  'raipur': { lat: 21.1348, lng: 81.6686 },
  'bhilai': { lat: 21.2167, lng: 81.4333 },
  'durg': { lat: 21.1904, lng: 81.2849 },
  'bilaspur': { lat: 22.0735, lng: 82.1392 },
};

const VERIFIED_HOSPITAL_COORDS = [
  { match: ['aiims raipur', 'tatibandh'],                     lat: 21.2561, lng: 81.5789 },
  { match: ['ramkrishna care', 'pachpedi', 'pachpedhi'],     lat: 21.2131, lng: 81.6537 },
  { match: ['ambedkar memorial', 'mekahara', 'moudhapara'],  lat: 21.2497, lng: 81.6400 },
  { match: ['jln hospital', 'jawaharlal nehru', 'sector 9'], lat: 21.1887, lng: 81.3154 },
  { match: ['apollo bsr', 'smriti nagar'],                  lat: 21.2162, lng: 81.3233 },
  { match: ['shri shankaracharya medical'],                  lat: 21.2100, lng: 81.4350 },
  { match: ['sstc', 'technical campus'],                    lat: 21.1900, lng: 81.4280 },
  { match: ['ssipmt'],                                      lat: 21.2514, lng: 81.6296 },
  { match: ['aiims new delhi', 'ansari nagar'],             lat: 28.5659, lng: 77.2090 },
  { match: ['max super speciality'],                        lat: 28.5245, lng: 77.2167 },
  { match: ['nimhans'],                                     lat: 12.9447, lng: 77.5946 },
  { match: ['tata memorial'],                               lat: 18.9988, lng: 72.8370 },
  { match: ['apollo hospitals chennai', 'greams road'],     lat: 13.0569, lng: 80.2518 },
  { match: ['fortis hospital noida', 'sector 62'],          lat: 28.6271, lng: 77.3769 },
];

export const getKnownHospitalCoordinates = (name = '', address = '') => {
  const addrStr = typeof address === 'string'
    ? address
    : [address?.street, address?.city, address?.state, address?.pincode].filter(Boolean).join(' ');
  const haystack = `${name} ${addrStr}`.toLowerCase();
  for (const entry of VERIFIED_HOSPITAL_COORDS) {
    if (entry.match.some(m => haystack.includes(m))) {
      return { lat: entry.lat, lng: entry.lng };
    }
  }
  return null;
};

export const getCityCoordinates = (cityName) => {
  const key = (cityName || '').toLowerCase().trim();
  if (CITY_COORDINATES[key]) {
    return {
      lat: CITY_COORDINATES[key].lat,
      lng: CITY_COORDINATES[key].lng
    };
  }
  // Default to India center (no random jitter — stable coordinates)
  return { lat: 20.5937, lng: 78.9629 };
};

export const getRegisteredHospitalsFromStorage = () => {
  try {
    const custom = JSON.parse(localStorage.getItem('neolife_registered_hospitals') || '[]');
    return Array.isArray(custom) ? custom : [];
  } catch (e) {
    return [];
  }
};

export const registerHospitalInRegistry = (hospitalData) => {
  const custom = getRegisteredHospitalsFromStorage();

  const city = hospitalData.address?.city || hospitalData.city || hospitalData.district || hospitalData.state || 'Delhi';
  const coords = getCityCoordinates(city);

  const name = hospitalData.name || hospitalData.hospitalLegalName || hospitalData.displayName || 'Registered Hospital';
  const addressStr = typeof hospitalData.address === 'string' 
    ? hospitalData.address 
    : `${hospitalData.address?.street || hospitalData.addressLine1 || 'Hospital Campus'}, ${hospitalData.address?.city || city} - ${hospitalData.address?.pincode || hospitalData.pin || ''}`;

  const newHosp = {
    ...hospitalData,
    id: hospitalData.id || hospitalData._id || `hosp-reg-${Date.now()}`,
    name: name,
    addressString: addressStr,
    address: typeof hospitalData.address === 'object' ? hospitalData.address : { street: addressStr, city: city, state: hospitalData.state || 'Delhi', pincode: hospitalData.pin || '' },
    lat: hospitalData.lat || hospitalData.location?.lat || coords.lat,
    lng: hospitalData.lng || hospitalData.location?.lng || coords.lng,
    city: city,
    status: hospitalData.status || 'PENDING_VERIFICATION',
    submittedAt: hospitalData.submittedAt || new Date().toISOString(),
  };

  const existingIdx = custom.findIndex(h => h.name.toLowerCase() === newHosp.name.toLowerCase());
  if (existingIdx !== -1) {
    custom[existingIdx] = newHosp;
  } else {
    custom.push(newHosp);
  }

  localStorage.setItem('neolife_registered_hospitals', JSON.stringify(custom));
  return newHosp;
};

let BACKEND_HOSPITALS = null;

export const initHospitals = async () => {
  try {
    const res = await getHospitals();
    const arr = Array.isArray(res) ? res : (res?.data?.hospitals || res?.hospitals || []);
    BACKEND_HOSPITALS = arr.map(h => {
      const name = h.name || h.hospitalLegalName || h.displayName || 'Unknown Hospital';
      const city = h.city || h.address?.city || h.district || h.state || 'Delhi';
      const knownCoords = getKnownHospitalCoordinates(name, h.address);
      const fallbackCoords = knownCoords || getCityCoordinates(city);
      return {
        id: h.id || h._id || `hosp-reg-${Math.random()}`,
        name,
        address: typeof h.address === 'string' ? h.address : `${h.address?.street || 'Campus'}, ${city}`,
        lat: h.lat || h.geoLocation?.coordinates?.[1] || h.location?.lat || fallbackCoords.lat,
        lng: h.lng || h.geoLocation?.coordinates?.[0] || h.location?.lng || fallbackCoords.lng,
        city,
        ...h
      };
    });
  } catch (err) {
    console.warn('Failed to fetch backend hospitals, using defaults.', err);
    BACKEND_HOSPITALS = null;
  }
};

export const getALLHospitals = () => {
  if (BACKEND_HOSPITALS !== null && BACKEND_HOSPITALS.length > 0) {
    return BACKEND_HOSPITALS;
  }
  const registered = getRegisteredHospitalsFromStorage();
  return [...DEFAULT_HOSPITALS, ...registered];
};

export const HOSPITALS = getALLHospitals();

export const getHospitalByName = (name) => {
  const all = getALLHospitals();
  const searchName = String(name || '').toLowerCase().trim();
  if (!searchName) return null;

  // 1. Exact match
  const exact = all.find(h => String(h?.name || '').toLowerCase().trim() === searchName);
  if (exact) return exact;

  // 2. Partial/contains match (e.g. "Max Super" matches "Max Super Speciality Hospital")
  const partial = all.find(h => {
    const hName = String(h?.name || '').toLowerCase().trim();
    return hName.includes(searchName) || searchName.includes(hName);
  });
  if (partial) return partial;

  // 3. Return null — do NOT return all[0] which silently gives wrong coordinates
  return null;
};
