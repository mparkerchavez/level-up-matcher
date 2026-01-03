# LA Youth Mentoring Nexus - Design Guidelines

## Design Approach
**Professional & Trustworthy**: Clean, accessible design aligned with LA Youth Mentoring Nexus branding. Blue-focused color palette conveying trust, stability, and professionalism while remaining approachable for youth and social workers.

## Brand Colors (LA Youth Mentoring Nexus)

### Primary Palette
| Color | Hex | HSL | Usage |
|-------|-----|-----|-------|
| **Primary Blue** | #0B64A4 | 205 87% 34% | Primary buttons, links, key actions |
| **Secondary Blue** | #12A1DC | 198 85% 47% | Secondary actions, highlights, accents |
| **Accent Blue** | #D7EEF9 | 199 74% 91% | Backgrounds, subtle highlights, badges |
| **Navy (Headers)** | #0A3757 | 205 79% 19% | Text headers, sidebar backgrounds |
| **Body Text** | #1C1C1C | 0 0% 11% | Primary body text |
| **Background** | #FFFFFF | 0 0% 100% | Page and card backgrounds |

### Dark Mode Palette
- Background: Very dark navy (205 79% 8%)
- Cards: Dark navy (205 60% 12%)
- Primary: Secondary Blue for better visibility
- Text: Near-white (0 0% 95%)

## Typography System
- **Primary Font**: Inter (Google Fonts) - exceptional readability for forms and data
- **Display Font**: Poppins (Google Fonts) - friendly, rounded headlines
- **Hierarchy**:
  - Hero/Page Titles: Poppins 48px/56px bold
  - Section Headers: Poppins 32px/40px semibold
  - Card Titles: Inter 20px/28px semibold
  - Body Text: Inter 16px/24px regular
  - Form Labels: Inter 14px/20px medium
  - Helper Text: Inter 14px/20px regular

## Layout System
**Spacing Scale**: Tailwind units 4, 6, 8, 12, 16, 20 for consistent rhythm
- Component padding: p-6 to p-8
- Section spacing: py-16 to py-24
- Card gaps: gap-6 to gap-8
- Form field spacing: space-y-6

**Container Strategy**:
- Max-width: max-w-7xl for main content
- Forms: max-w-2xl centered for focus
- Card grids: Full width with responsive columns

## Core Page Structures

### Landing Page (Public-facing)
1. **Hero Section** (80vh):
   - Large hero image showing diverse youth in supportive environment
   - Centered headline with Poppins
   - Dual CTAs: "Find Programs" (primary) + "For Social Workers" (secondary)
   - Buttons have backdrop-blur-lg bg-white/20 treatment over image
   - Trust indicator: "Connecting 500+ foster youth with opportunities"

2. **Impact Stats** (3-column grid):
   - Youth served, Programs partnered, Success stories
   - Large numbers with supporting context

3. **How It Works** (3-step visual flow):
   - Icon-driven cards showing: Complete Profile → Get Matched → Level Up
   - Illustrated journey with connecting lines

4. **Program Categories** (4-column grid):
   - Educational, Creative Arts, Sports & Wellness, Career Development
   - Image cards with category overlays

5. **Testimonials** (2-column staggered):
   - Youth success stories with photos
   - Pull quotes with supporting program details

6. **Footer**: Newsletter signup, quick links, contact info, partner logos

### Youth Intake Form Page
**Layout**: Single-column centered form (max-w-2xl)
- Progress indicator at top showing form sections
- Grouped sections with clear headings
- Form sections: Personal Info, Interests, Goals, Availability
- Field types: Text inputs, multi-select chips, range sliders (age/grade), textarea for goals
- Sticky CTA bar at bottom with "Save Progress" + "Find Matches" buttons
- Supportive microcopy throughout: "We're here to help you find the perfect fit"

### Program Matching Results Page
**Tiered Card Layout**:
1. **Best Matches Section** (2-column grid lg:grid-cols-2):
   - Prominent cards with program images
   - Match percentage badge (top-right corner)
   - Program title, organization, key details
   - "Learn More" + "Express Interest" CTAs

2. **Good Matches Section** (3-column grid lg:grid-cols-3):
   - Slightly condensed card design
   - Same information hierarchy, reduced image size

3. **More Options Section** (4-column grid lg:grid-cols-4):
   - Compact cards focusing on essentials
   - Expandable on click for full details

**Card Anatomy** (all tiers):
- Program image (16:9 aspect)
- Category badge
- Organization logo
- Title + brief description
- Key attributes: Age range, Time commitment, Location
- Match indicator with reasoning ("Matches your interest in: Art, Leadership")

### Social Worker Dashboard
**Layout**: Sidebar + main content
- Left sidebar (w-64): Navigation, youth roster, quick actions
- Main area: Youth overview cards in masonry grid
- Each card: Youth name, current programs, match recommendations count, last activity
- Action buttons: "View Profile", "Find Programs", "Send Update"

## Component Library

**Buttons**:
- Primary: Rounded-lg px-6 py-3, semibold text
- Secondary: Outline style with same padding
- Ghost: Text-only with hover underline
- Icon buttons: Square/circular for actions

**Cards**:
- Border radius: rounded-xl
- Shadow: Subtle elevation (shadow-md), lift on hover (shadow-lg)
- Padding: p-6 to p-8
- White background with subtle border

**Form Inputs**:
- Height: h-12 for text inputs
- Border: 2px solid with focus ring
- Rounded: rounded-lg
- Label above, helper text below
- Error states with icon + message

**Badges/Tags**:
- Pill-shaped (rounded-full)
- Small padding (px-3 py-1)
- Used for categories, match scores, status

**Navigation**:
- Top nav: Horizontal with logo left, primary actions right
- Dashboard sidebar: Vertical stacked links with icons
- Mobile: Hamburger menu transforming to slide-out drawer

## Images

**Hero Image**: 
Wide landscape photo of diverse teenagers/young adults in collaborative environment (classroom, workshop, or community center). Bright, hopeful atmosphere with natural lighting. Image should feel authentic, not overly staged.

**Program Category Cards**: 
Action shots of youth engaged in activities - art studio, sports field, computer lab, performance stage. Each image represents category theme.

**Testimonial Section**:
Portrait-style photos of youth participants (can use diverse stock photography). Natural, approachable headshots.

**Program Matching Cards**:
Each program has representative image - facility, activity, or logo-based graphic for programs without photos.

## Accessibility Essentials
- All form inputs include visible labels and aria-labels
- Focus indicators on all interactive elements (ring-2 ring-offset-2)
- Sufficient color contrast ratios maintained throughout
- Skip navigation links for keyboard users
- Alt text for all images
- Form validation with clear error messaging

## Key Principles
- **Supportive Not Condescending**: Encourage without talking down
- **Clear Hierarchy**: Youth easily understand what to do next
- **Celebration**: Highlight progress and matches as achievements
- **Trust Building**: Professional design instills confidence in social workers