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
  email: 'amber.yang@uwaterloo.ca' as string | null,
  linkedin: 'https://www.linkedin.com/in/amberyang17',
  github: 'https://github.com/AmberY17',
  resume: '/amber-yang-resume.pdf' as string | null,
  coursework: 'Autonomous Vehicles, Software Design and Architectures, Machine Learning',
};

export const intro = {
  greeting: 'Hi, my name is Amber.',
  body: 'Computer engineering student at the University of Waterloo, graduating May 2027, with coursework in autonomous vehicles. I build the interfaces between people and autonomous machines.',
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
      '2M+ monthly users on a flyer app I made dynamic and responsive',
      '21% month-over-month growth',
      '400+ tests while migrating the app to TypeScript',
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
      '5 pages in an end-to-end vehicle service booking flow',
      '30+ React components, including a drag-and-drop calendar',
      '10+ Node.js REST endpoints',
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
      '400+ end-to-end and unit tests, zero regressions',
      '90% test coverage across user flows',
      '40+ reusable components from a legacy site, 20% smaller codebase',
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
      '75% less navigation friction for 180,000+ corporate clients',
      '12+ components and 5+ APIs in a brand-new web extension',
      '100% visual and behavioural accuracy across 3 platforms',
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
      '60% less manual data entry, with keyboard-accessible smart autocomplete',
      '5x faster icon loading, from ~500 ms to ~100 ms',
      'Intern Striver award: one intern in a cohort of 20',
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
      '7 products moved onto the first design system',
      '53K+ one-off style values reduced to 0',
      '100% pass rate for secure sign-in in an LLM browser agent',
    ],
    stop: 'Lindy',
    seat: 'Front row, facing forward',
    object: 'sketchbook',
    scenery: 'Downtown waterfront',
    event: 'Pull over',
    access: 'Haptic arrival',
  },
];

// From the résumé (Technical Skills).
export const skillGroups: { label: string; items: string[] }[] = [
  { label: 'Languages', items: ['TypeScript', 'JavaScript', 'Python', 'C++', 'C', 'Java', 'Rust', 'SQL'] },
  { label: 'Frameworks', items: ['React', 'Next.js', 'Node.js', 'Redux Toolkit', 'GraphQL', 'MobX', 'Tailwind'] },
  { label: 'Tools', items: ['GitHub Actions', 'Docker', 'AWS', 'Temporal', 'Sentry', 'Datadog', 'PostHog', 'PostgreSQL', 'MongoDB', 'Redis'] },
  { label: 'Testing', items: ['Cypress', 'Playwright', 'Jest', 'Vitest', 'React Testing Library', 'Storybook'] },
];
export const skills = skillGroups.flatMap((g) => g.items);
