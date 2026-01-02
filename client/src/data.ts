export const PROGRAM_DATABASE = [
  // ENCINO / VALLEY (Zone: SF Valley)
  {
    id: 1,
    name: "AYSO Region 33 (Encino)",
    category: "Sports",
    description: "Premier non-profit volunteer soccer organization. Focuses on community and player development.",
    zone: "SF Valley",
    zipCodes: ["91316", "91436", "91335"],
    ages: [4, 18],
    isFree: false, // Has fees but offers scholarships
    hasScholarship: true,
    isSchoolRestricted: false,
    tags: ["Soccer", "Sports", "Team", "Outdoor", "Active"],
    link: "https://www.ayso33.org/"
  },
  {
    id: 2,
    name: "Valley Art Workshop",
    category: "Arts",
    description: "Offers teen master classes in Game Design, Colored Pencil, and illustration.",
    zone: "SF Valley",
    zipCodes: ["91316", "91335"],
    ages: [12, 18],
    isFree: false, 
    hasScholarship: true,
    isSchoolRestricted: false,
    tags: ["Art", "Drawing", "Design", "Creative", "Quiet", "Small Group"],
    link: "http://www.valleyartworkshop.com/"
  },
  {
    id: 3,
    name: "San Fernando Valley Rush",
    category: "Sports",
    description: "Non-profit track club dedicated to youth fitness and mentoring.",
    zone: "SF Valley",
    zipCodes: ["91331", "91401"],
    ages: [5, 18],
    isFree: false,
    hasScholarship: true,
    isSchoolRestricted: false,
    tags: ["Track", "Running", "Sports", "Fitness", "Active"],
    link: "https://sfvrush.com/"
  },
  
  // LANCASTER (Zone: Antelope Valley)
  {
    id: 4,
    name: "Best Buy Teen Tech Center",
    category: "Gaming/Tech",
    description: "FREE, drop-in creative tech space with high-end gaming, coding, and music production rigs.",
    zone: "Antelope Valley",
    zipCodes: ["93534", "93535", "93536"],
    ages: [12, 19],
    isFree: true,
    hasScholarship: false,
    isSchoolRestricted: false,
    tags: ["Gaming", "Coding", "Music Production", "Technology", "Video Games", "Independent", "Drop-in"],
    link: "https://www.avbgc.org/teen-tech-center"
  },
  {
    id: 5,
    name: "AV Rams Youth Football",
    category: "Sports",
    description: "Local non-profit youth football league with a strong community focus.",
    zone: "Antelope Valley",
    zipCodes: ["93534", "93536"],
    ages: [6, 14],
    isFree: false,
    hasScholarship: true,
    isSchoolRestricted: false,
    tags: ["Football", "Sports", "Team", "Active"],
    link: "https://www.antelopevalleyrams.com/"
  },

  // LOS ANGELES (Zone: Metro LA / South LA)
  {
    id: 7,
    name: "Styles 4 Kidz",
    category: "Identity/Skill",
    description: "Non-profit workshops building confidence through hair care education for youth and caregivers.",
    zone: "Metro LA",
    zipCodes: ["90001", "90044", "90062"],
    ages: [5, 18],
    isFree: false,
    hasScholarship: true,
    isSchoolRestricted: false,
    tags: ["Hair", "Beauty", "Identity", "Culture", "Black/African American", "Caregiver"],
    link: "https://styles4kidz.org/"
  },
  {
    id: 8,
    name: "Las Fotos Project",
    category: "Arts",
    description: "Non-profit photography mentorship for teenage girls. Uses art for self-expression and advocacy.",
    zone: "Metro LA",
    zipCodes: ["90033", "90063"],
    ages: [13, 18],
    isFree: true,
    hasScholarship: false,
    isSchoolRestricted: false,
    tags: ["Photography", "Art", "Mentorship", "Girls", "Creative", "Social Justice"],
    link: "https://www.lasfotosproject.org/"
  },
  {
    id: 9,
    name: "WriteGirl",
    category: "Mentorship",
    description: "Gold Standard non-profit. Creative writing and mentorship specifically for girls 13-18.",
    zone: "Metro LA",
    zipCodes: ["90012", "90028"],
    ages: [13, 18],
    isFree: true,
    hasScholarship: false,
    isSchoolRestricted: false,
    tags: ["Writing", "Mentorship", "Creative", "Girls", "Arts", "Quiet"],
    link: "https://www.writegirl.org/"
  },
  {
    id: 10,
    name: "Peace4Kids",
    category: "Enrichment",
    description: "Saturday program for foster youth (ages 4-18) focused on creative expression and life skills.",
    zone: "South LA",
    zipCodes: ["90220", "90222"],
    ages: [4, 18],
    isFree: true,
    hasScholarship: false,
    isSchoolRestricted: false,
    tags: ["Foster Youth", "Mentorship", "Life Skills", "Community", "Wraparound"],
    link: "https://www.peace4kids.org/"
  },
  {
    id: 11,
    name: "LA County YDS-ILP",
    category: "Life Skills",
    description: "The only entity paying for driving lessons and insurance for foster youth.",
    zone: "Countywide",
    zipCodes: ["ALL"],
    ages: [16, 21],
    isFree: true,
    hasScholarship: false,
    isSchoolRestricted: false,
    tags: ["Driving", "Life Skills", "Foster Youth", "Transportation", "Essential"],
    link: "https://probation.lacounty.gov/yds-ilp-overview/"
  },
  
  // DOWNEY / BELLFLOWER (Zone: Gateway Cities)
  {
    id: 13,
    name: "Rancho Los Amigos Rehab Volunteer",
    category: "Career",
    description: "Volunteer program at world-renowned hospital. Minimum age 15. Excellent medical career exposure.",
    zone: "Gateway Cities",
    zipCodes: ["90242", "90241"],
    ages: [15, 18],
    isFree: true,
    hasScholarship: false,
    isSchoolRestricted: false,
    tags: ["Medical", "Career", "Volunteer", "Health", "Service"],
    link: "https://dhs.lacounty.gov/rancho/"
  },
  {
    id: 14,
    name: "Hippocrates Circle",
    category: "Identity/Career",
    description: "Kaiser Permanente's mentorship program for underrepresented youth in medicine.",
    zone: "Gateway Cities",
    zipCodes: ["90242"],
    ages: [11, 14], // Middle school focus
    isFree: true,
    hasScholarship: false,
    isSchoolRestricted: true, // Often school based
    tags: ["Medical", "Mentorship", "Career", "Identity", "School"],
    link: "https://hippocratescircle.kaiserpermanente.org/"
  },

  // RIVERSIDE (Zone: Riverside)
  {
    id: 16,
    name: "Rockstars of Tomorrow (Murrieta)",
    category: "Music",
    description: "BandCore program places teens in real bands (Rock/Metal) to rehearse and perform.",
    zone: "Riverside",
    zipCodes: ["92562", "92563"],
    ages: [10, 18],
    isFree: false,
    hasScholarship: false, // Commercial
    isSchoolRestricted: false,
    tags: ["Music", "Guitar", "Band", "Metal", "Rock", "Performance"],
    link: "https://www.rockstarsoftomorrow.com/"
  },
  {
    id: 17,
    name: "Pechanga TANF Youth Services",
    category: "Identity",
    description: "Culturally specific youth program for Native American families in Riverside County.",
    zone: "Riverside",
    zipCodes: ["92530", "92532"],
    ages: [5, 18],
    isFree: true,
    hasScholarship: false,
    isSchoolRestricted: false,
    tags: ["Native American", "Culture", "Mentorship", "Identity", "Community"],
    link: "https://www.pechanga-nsn.gov/"
  },
  
  // COUNTYWIDE / VIRTUAL
  {
    id: 18,
    name: "Kidsave Weekend Miracles",
    category: "Mentorship",
    description: "Open hosting & mentorship specifically for older LA foster youth (9-17). Focuses on fun weekend connections.",
    zone: "Countywide",
    zipCodes: ["ALL"],
    ages: [9, 17],
    isFree: true,
    hasScholarship: false,
    isSchoolRestricted: false,
    tags: ["Foster Youth", "Mentorship", "Connection", "Weekend", "Fun"],
    link: "https://www.kidsave.org/"
  },
  {
    id: 19,
    name: "United Friends of the Children",
    category: "Support",
    description: "Gold Standard CBO. College Readiness Program offers 11+ years of support for foster youth.",
    zone: "Countywide",
    zipCodes: ["ALL"],
    ages: [12, 24],
    isFree: true,
    hasScholarship: false,
    isSchoolRestricted: false,
    tags: ["Foster Youth", "College", "Support", "Mentorship", "Academic"],
    link: "https://www.unitedfriends.org/"
  }
];
