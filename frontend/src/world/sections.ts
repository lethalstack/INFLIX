import { DiscoveryGlobe } from './DiscoveryGlobe';
import { UserRoundPlus, createLucideIcon, MessagesSquare, UserRound } from 'lucide-react';

const PostNote = createLucideIcon('PostNote', [
  ['path', { d: 'M8 21H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v5', key: 'page' }],
  ['path', { d: 'M8 2v2m4-2v2m4-2v2M8 9h8m-8 4h4', key: 'lines' }],
  ['path', { d: 'M13 22v-3l6-6a1.5 1.5 0 0 1 2 0l1 1a1.5 1.5 0 0 1 0 2l-6 6z', key: 'pen' }],
]);

export const sections = [
  {
    name: 'Discovery',
    icon: DiscoveryGlobe,
    description: 'Find people who want to watch the same movies and series as you.',
  },
  {
    name: 'Requests',
    icon: UserRoundPlus,
    description: 'Review invitations you’ve received and follow requests you’ve sent.',
  },
  {
    name: 'My Posts',
    icon: PostNote,
    description: 'Invite someone to watch with you. Each invitation lasts 24 hours.',
  },
  {
    name: 'Connections',
    icon: MessagesSquare,
    description: 'Chat privately with accepted partners and plan a time to watch.',
  },
  {
    name: 'My Profile',
    icon: UserRound,
    description: 'Share your favourite films, languages and watching preferences.',
  },
] as const;
