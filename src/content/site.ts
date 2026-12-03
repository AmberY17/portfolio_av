// Single source of truth for all text on the site.
// The tour, the receipt and the minimal page all read from this file.

export const profile = {
  name: 'Amber Yang',
  firstName: 'Amber',
  role: 'Software Engineer',
  school: 'Computer Engineering, University of Waterloo',
  grad: 'May 2027',
  pitch: 'I build the interfaces between people and autonomous machines.',
  seeking: 'Looking for new grad software engineering roles in physical AI and autonomous vehicles.',
  // TODO(Amber): confirm the personal address to show. Hidden while null.
  email: null as string | null,
  linkedin: 'https://www.linkedin.com/in/amberyang17',
  github: 'https://github.com/AmberY17',
  // TODO(Amber): add the PDF to /public and set this to '/amber-yang-resume.pdf'.
  resume: null as string | null,
};

export const intro = {
  greeting: 'Hi, my name is Amber.',
  body: 'Computer engineering student at the University of Waterloo, graduating May 2027. I build the interfaces between people and autonomous machines.',
  cta: "Let's start the ride.",
};

export type ObjectKind = 'tablet' | 'calendar' | 'dashboard' | 'blocks' | 'laptop' | 'sketchbook';

export interface Ride {
  id: string;
  company: string;
  title: string;
  dates: string;
  headline: string;
  points: string[];
  /** Short label used by the route bar and the receipt. */
  stop: string;
  seat: string;
  object: ObjectKind;
  scenery: string;
  event: string;
  access: string;
}

// Titles match the résumé. Edit here; every page updates.
export const rides: Ride[] = [
  {
    id: 'reebee',
    company: 'Reebee',
    title: 'Frontend Engineering Intern',
    dates: 'Sep – Dec 2022',
    headline: 'Flyers that move',
    points: [
      'Made a static flyer app used by 2M+ people a month dynamic and responsive',
      '21% month-over-month growth',
      'Migrated the app to TypeScript, with 400+ tests',
    ],
    stop: 'Reebee',
    seat: 'Front row, facing forward',
    object: 'tablet',
    scenery: 'City market street',
    event: 'Red light',
    access: 'Voice command',
  },
  {
    id: 'ford',
    company: 'Ford of Canada',
    title: 'Frontend Engineering Intern',
    dates: 'May – Aug 2023',
    headline: 'Booking a service, end to end',
    points: [
      'Built the full service booking flow: 5 pages',
      '30+ React components',
      '10+ Node.js endpoints',
    ],
    stop: 'Ford',
    seat: 'Facing backward',
    object: 'calendar',
    scenery: 'Suburbs and a service centre',
    event: 'Pedestrian crossing',
    access: 'Low-floor ramp',
  },
  {
    id: 'arctic-wolf',
    company: 'Arctic Wolf',
    title: 'Frontend Engineering Intern',
    dates: 'Jan – Apr 2024',
    headline: 'Shipping without regressions',
    points: [
      '400+ tests, 90% coverage, zero regressions',
      'Refactored the security dashboard into 40+ components',
    ],
    stop: 'Arctic Wolf',
    seat: 'Reclined under a glass roof',
    object: 'dashboard',
    scenery: 'Forest highway',
    event: 'Lane change',
    access: 'Screen reader announcements',
  },
  {
    id: '1password-2025',
    company: '1Password',
    title: 'Software Engineering Intern',
    dates: 'Jan – Apr 2025',
    headline: 'A new web extension',
    points: [
      'Built a new web extension from 12+ components',
      '75% less navigation friction',
      'Used by 180,000+ corporate clients',
    ],
    stop: '1Password',
    seat: 'Back row, facing seats',
    object: 'blocks',
    scenery: 'Coast road',
    event: 'Right turn',
    access: 'Wheelchair bay',
  },
  {
    id: '1password-2026',
    company: '1Password',
    title: 'Software Engineering Intern',
    dates: 'Jan – Apr 2026',
    headline: 'Smarter autocomplete',
    points: [
      'Smart autocomplete cut manual entry by 60%',
      'Icons load 5x faster',
      'Intern Striver award',
    ],
    stop: '1Password II',
    seat: 'Side-facing lounge',
    object: 'laptop',
    scenery: 'Bridge and harbour',
    event: 'Urgent stop',
    access: 'Large text, high contrast',
  },
  {
    id: 'lindy',
    company: 'Lindy',
    title: 'Software Engineering Intern',
    dates: 'Sep – Dec 2026',
    headline: 'One design system, seven products',
    points: [
      'Built the first design system across 7 products',
      '53K+ one-off style values reduced to 0',
      'Secure sign-in for an LLM browser agent',
    ],
    stop: 'Lindy',
    seat: 'Front row, facing forward',
    object: 'sketchbook',
    scenery: 'Downtown waterfront',
    event: 'Pull over',
    access: 'Haptic arrival',
  },
];

// TODO(Amber): replace with the skills section of the résumé.
export const skills = ['TypeScript', 'JavaScript', 'React', 'Node.js', 'HTML & CSS', 'Testing', 'Design systems', 'Browser extensions'];
