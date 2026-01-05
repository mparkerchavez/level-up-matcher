import type { FallbackResource } from "./types";

// These are always shown, regardless of search results
export const FALLBACK_RESOURCES: FallbackResource[] = [
  {
    name: "Foster Club",
    url: "https://www.fosterclub.com/",
    description: "National network with resources for foster youth in all 50 states",
    type: "national"
  },
  {
    name: "California Youth Connection",
    url: "https://calyouthconn.org/",
    description: "Statewide advocacy and resources for foster youth in California",
    type: "state"
  },
  {
    name: "LA County DCFS Independent Living Program",
    url: "https://dcfs.lacounty.gov/ilp/",
    description: "Official county transition services for foster youth",
    type: "county"
  },
  {
    name: "United Friends of the Children",
    url: "https://www.unitedfriends.org/",
    description: "Education and career support for foster youth in Los Angeles",
    type: "county"
  },
  {
    name: "First Star UCLA Bruin Guardian Scholars Academy",
    url: "https://firststar.org/academies/ucla/",
    description: "College preparation and support for foster youth",
    type: "state"
  }
];

export function getFallbackResources(): FallbackResource[] {
  return FALLBACK_RESOURCES;
}
