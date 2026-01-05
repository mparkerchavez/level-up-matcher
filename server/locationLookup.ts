import type { LocationContext } from "./types";

// LA County ZIP to neighborhood mapping
// Start with a subset of common ZIPs - can expand over time
const LA_ZIP_DATA: Record<string, { neighborhood: string; adjacent: string[] }> = {
  // South LA
  "90011": { neighborhood: "South Los Angeles", adjacent: ["Historic South-Central", "Florence", "Exposition Park"] },
  "90037": { neighborhood: "South Los Angeles", adjacent: ["Vermont Square", "Exposition Park", "Florence"] },
  "90003": { neighborhood: "South Los Angeles", adjacent: ["Florence", "Watts", "Historic South-Central"] },
  "90044": { neighborhood: "Vermont-Slauson", adjacent: ["Hyde Park", "Vermont Square", "Florence"] },
  "90059": { neighborhood: "Watts", adjacent: ["Willowbrook", "South Los Angeles", "Compton"] },
  
  // East LA
  "90022": { neighborhood: "East Los Angeles", adjacent: ["Boyle Heights", "Commerce", "Montebello"] },
  "90023": { neighborhood: "East Los Angeles", adjacent: ["Boyle Heights", "Vernon", "Commerce"] },
  "90063": { neighborhood: "East Los Angeles", adjacent: ["Boyle Heights", "Lincoln Heights", "El Sereno"] },
  "90033": { neighborhood: "Boyle Heights", adjacent: ["East Los Angeles", "Lincoln Heights", "Downtown"] },
  
  // Central LA
  "90012": { neighborhood: "Downtown Los Angeles", adjacent: ["Chinatown", "Little Tokyo", "Arts District"] },
  "90013": { neighborhood: "Downtown Los Angeles", adjacent: ["Skid Row", "Arts District", "Little Tokyo"] },
  "90014": { neighborhood: "Downtown Los Angeles", adjacent: ["Fashion District", "South Park", "Financial District"] },
  "90015": { neighborhood: "South Park", adjacent: ["Downtown", "Pico-Union", "Fashion District"] },
  "90017": { neighborhood: "Downtown Los Angeles", adjacent: ["Westlake", "Pico-Union", "Koreatown"] },
  
  // Hollywood / Central
  "90028": { neighborhood: "Hollywood", adjacent: ["East Hollywood", "Los Feliz", "Hollywood Hills"] },
  "90038": { neighborhood: "Hollywood", adjacent: ["East Hollywood", "Hancock Park", "Koreatown"] },
  "90029": { neighborhood: "East Hollywood", adjacent: ["Los Feliz", "Silver Lake", "Hollywood"] },
  "90004": { neighborhood: "Los Feliz", adjacent: ["Silver Lake", "East Hollywood", "Griffith Park"] },
  
  // Westside
  "90024": { neighborhood: "Westwood", adjacent: ["Bel Air", "Brentwood", "West Los Angeles"] },
  "90025": { neighborhood: "West Los Angeles", adjacent: ["Sawtelle", "Westwood", "Mar Vista"] },
  "90064": { neighborhood: "Rancho Park", adjacent: ["Cheviot Hills", "Palms", "West Los Angeles"] },
  "90034": { neighborhood: "Palms", adjacent: ["Culver City", "Mar Vista", "Cheviot Hills"] },
  "90066": { neighborhood: "Mar Vista", adjacent: ["Venice", "Palms", "Del Rey"] },
  "90291": { neighborhood: "Venice", adjacent: ["Mar Vista", "Marina del Rey", "Santa Monica"] },
  "90401": { neighborhood: "Santa Monica", adjacent: ["Venice", "Ocean Park", "Brentwood"] },
  
  // San Fernando Valley
  "91402": { neighborhood: "Panorama City", adjacent: ["Van Nuys", "North Hollywood", "Arleta"] },
  "91405": { neighborhood: "Van Nuys", adjacent: ["Panorama City", "Sherman Oaks", "North Hollywood"] },
  "91601": { neighborhood: "North Hollywood", adjacent: ["Valley Village", "Studio City", "Burbank"] },
  "91606": { neighborhood: "North Hollywood", adjacent: ["Valley Village", "Van Nuys", "Panorama City"] },
  "91316": { neighborhood: "Encino", adjacent: ["Tarzana", "Sherman Oaks", "Lake Balboa"] },
  "91335": { neighborhood: "Reseda", adjacent: ["Tarzana", "Northridge", "Lake Balboa"] },
  "91324": { neighborhood: "Northridge", adjacent: ["Granada Hills", "Reseda", "North Hills"] },
  "91331": { neighborhood: "Pacoima", adjacent: ["Arleta", "Sun Valley", "San Fernando"] },
  "91352": { neighborhood: "Sun Valley", adjacent: ["Burbank", "North Hollywood", "Pacoima"] },
  
  // South Bay
  "90220": { neighborhood: "Compton", adjacent: ["Willowbrook", "Paramount", "Lynwood"] },
  "90221": { neighborhood: "Compton", adjacent: ["Long Beach", "Paramount", "Carson"] },
  "90247": { neighborhood: "Gardena", adjacent: ["Harbor Gateway", "Torrance", "Hawthorne"] },
  "90250": { neighborhood: "Hawthorne", adjacent: ["Lawndale", "Inglewood", "Gardena"] },
  "90301": { neighborhood: "Inglewood", adjacent: ["Hawthorne", "Lennox", "Hyde Park"] },
  "90501": { neighborhood: "Torrance", adjacent: ["Gardena", "Carson", "Lomita"] },
  "90802": { neighborhood: "Long Beach", adjacent: ["Signal Hill", "Carson", "San Pedro"] },
  
  // Harbor
  "90731": { neighborhood: "San Pedro", adjacent: ["Wilmington", "Harbor City", "Long Beach"] },
  "90744": { neighborhood: "Wilmington", adjacent: ["San Pedro", "Carson", "Harbor City"] },
  "90710": { neighborhood: "Harbor City", adjacent: ["Wilmington", "Torrance", "San Pedro"] },
};

// Default fallback for unknown ZIPs
const DEFAULT_LOCATION = {
  neighborhood: "Los Angeles",
  adjacent: []
};

export function getLocationFromZip(zip: string): LocationContext {
  const zipData = LA_ZIP_DATA[zip] || DEFAULT_LOCATION;
  
  return {
    zip,
    neighborhood: zipData.neighborhood,
    adjacentNeighborhoods: zipData.adjacent,
    city: "Los Angeles",  // Could be expanded for non-LA zips
    county: "Los Angeles",
    state: "California"
  };
}

// Helper to check if a ZIP is in our detailed lookup
export function hasDetailedLocation(zip: string): boolean {
  return zip in LA_ZIP_DATA;
}

// Get all neighborhoods for broader searches
export function getSearchNeighborhoods(zip: string): string[] {
  const location = getLocationFromZip(zip);
  return [location.neighborhood, ...location.adjacentNeighborhoods];
}
