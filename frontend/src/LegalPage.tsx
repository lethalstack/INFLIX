import DeleteAccount from './DeleteAccount';
import { SiteHeader } from './SiteHeader';
import { trackHeader } from './siteScroll';
import { SiteFooter } from './SiteFooter';
import { useEffect } from 'react';
import { ArrowUp, Cookie, FileText, ShieldCheck } from 'lucide-react';
import LicenseList from './LicenseList';
import CopyrightReport from './CopyrightReport';
import { MessageCircle } from 'lucide-react';
import './LegalPage.css';

const pages = {
  'delete-account': {
    title: 'Delete your INFLIX account',
    icon: ShieldCheck,
    intro: 'This is permanent. To take a break, sign out instead.',
    sections: [
      ['Confirm your identity', 'Sign in here with your INFLIX account. We require a sign-in within the last ten minutes. Check the email below and type DELETE to confirm. You can do this in a browser without installing the app.'],
      ['What gets deleted', 'We delete your login, sign-in sessions, World profile, posts, requests, connections and their message threads, notification preferences and linked subscriptions. Account-linked private IZO history and files are queued for cleanup.'],
      ['What may remain', 'Room activity, shared files and older guest or device-based IZO chats are tied to a room identity and can remain until room cleanup. Other people may have saved copies. We keep World and IZO reports for up to 90 days plus the next cleanup run to investigate abuse. Contact us for help with those records.']
    ],
  },
  licenses: {
    title: 'Open-source licenses',
    icon: FileText,
    intro: 'INFLIX is built with open-source software. Select a library to read its license and credits.',
    sections: [],
  },
  copyright: {
    title: 'Copyright report',
    icon: FileText,
    intro: 'If you own the rights to a work or represent the owner, you can report unauthorized use on INFLIX here.',
    sections: [
      ['What to include', 'Identify the original work and where you saw it on INFLIX. For a live room, include the room code, date, time and time zone. Please leave out passwords and private documents.'],
      ['How we use your report', 'Your report and email go to the INFLIX team for review. We may contact you for more information. Submitting a report does not automatically remove content.'],
    ],
  },
  terms: {
    title: 'Terms of Service',
    icon: FileText,
    intro: 'These terms cover your use of INFLIX, including guest rooms, INFLIX World and IZO.',
    sections: [
      [
        'Using INFLIX',
        'By using INFLIX, you agree to these terms. If you disagree, stop using the service. You must be able to enter this agreement where you live. If you need a parent or guardian’s permission, get it before using INFLIX.',
      ],
      [
        'Accounts and guest access',
        'You can join a room as a guest. Some features, including INFLIX World, require an account. Give accurate account information, keep passwords and verification codes private, and report suspected misuse. Sign out on shared devices.',
      ],
      [
        'Hosting a room',
        'Share room codes only with people you want to invite. Anyone who receives a link may be able to join. Hosts can manage participants, control playback and end the room. Ask before recording, taking screenshots or sharing anyone else’s voice, image or messages.',
      ],
      [
        'Media and ownership',
        'Use only media you have permission to play and share with the people in your room. INFLIX provides synchronization and communication tools. It does not grant rights to films, music or streams, or provide access to paid services. Follow each provider’s terms and do not bypass access controls.',
      ],
      [
        'Your contributions',
        'You retain your rights in what you post. You give INFLIX permission to store, process, resize, transmit and display that content as needed to provide the features you use. For example, a World invitation and poster can appear in Discovery. Only submit content you have the right to share.',
      ],
      [
        'Community standards',
        'Do not publish pornography, groom or sexually exploit children, promote hatred or violence, harass, threaten, impersonate or exploit others. Do not share illegal material, intimate images without consent, sexual content involving minors or anyone’s private details without permission. Spam, scams, malicious links, automated abuse and interference with the service are prohibited.',
      ],
      [
        'Using IZO',
        'Room AI is visible to other room participants. Use Private AI for questions you want to keep out of the shared conversation. Avoid sensitive information in either mode. Responses may contain mistakes. Check important facts before relying on them.',
      ],
      [
        'Reports and restrictions',
        'Use Report in World or IZO to send the reported content to our team for review. Use the Contact us link below to report abuse or a rights concern. Identify the affected material, where it appeared and how we can contact you. We may remove content, restrict features or suspend access to address abuse, protect users or meet legal obligations. You can ask for a review through the contact page.',
      ],
      [
        'Availability and responsibility',
        'Playback depends on your connection, device and third-party services. Rooms and conversations may expire. Keep separate copies of material you need. To the extent permitted by law, we provide the service as available and exclude liability for indirect losses. Nothing here limits rights or liability that cannot legally be excluded.',
      ],
      [
        'Leaving and changes',
        'You can stop using INFLIX at any time. Leaving a room or signing out does not delete your account. Visit /delete-account to permanently delete your account. We may revise these terms as features change. We will update the date on this page and provide additional notice when required.',
      ],
    ],
  },
  privacy: {
    title: 'Privacy Policy',
    icon: ShieldCheck,
    intro:
      'What INFLIX processes, who can see it and the choices you have when you watch together.',
    sections: [
      [
        'Guests and accounts',
        'Guest rooms use a display name and a browser session identifier to recognize you when you return. An account adds your email, sign-in records, password verification data and any profile details you provide. We use these to authenticate you, recover access and personalize the service.',
      ],
      [
        'What a room shares',
        'Files uploaded for playback use public storage links. Anyone with the link may access them. Removal from the queue or closing the room triggers cleanup, with a daily sweep for uploads over 24 hours old. Participants can see your room name, profile image, presence, shared messages, reactions, queue items and playback changes. When you enable your microphone, camera or screen sharing, other participants receive that media. They may save what they see or hear. Stop sharing before opening private content.',
      ],
      [
        'Vimeo and Twitch discovery',
        'When you search, we send your query to the selected platform. Browsing a channel sends its identifier. We do not save a search history. Thumbnails and embedded players connect your browser to the provider, which receives network and device information and may use cookies. Playing or queueing a result shares its title and link with your room and stores them with the room queue.',
      ],
      [
        'Direct connections',
        'Calls, screen sharing and media from a device may travel directly between participants or through a relay. Direct connections can expose network addresses to peers. Connection services process network information to establish and maintain the session.',
      ],
      [
        'INFLIX World',
        'Other members can discover your invitations and view profile details such as your photo, country, languages and interests. Connection requests identify the sender and the invitation. Private messages are shared with the connected person. You can edit your profile, hide online and last-seen information, close posts or remove connections.',
      ],
      [
        'Notifications',
        'We use your email for account security, recovery and moderation notices. Newly verified accounts start with email notifications for World activity, invitations and weekly summaries or hangout reminders enabled. Turn them off in Settings under Notifications or unsubscribe from individual emails. Promotional emails require separate consent. Resend processes delivery. With permission, INFLIX uses your browser push subscription to deliver public watch invitations, room alerts and private message alerts. We use your device time zone to schedule up to two daily hangout reminders for signed-in users. If you share online status, accepted connections can receive a push or email alert when you come online. Public titles and sender names may appear on your lock screen. We associate a device identifier with your current session and room, and remove inactive subscriptions after 90 days. You can mute alerts in Settings under Notifications or revoke permission in your browser.',
      ],
      [
        'IZO conversations',
        'Private AI keeps your conversation out of the shared room chat. Room AI shares it with room participants. INFLIX processes prompts, conversation context and attachments to generate and restore replies. Depending on the request, configured AI providers such as Groq, Cloudflare or OpenRouter may process this content. Search queries may go to Tavily. Reporting a response sends its text and associated analysis or sources to our team. We keep World and IZO reports for abuse review for 90 days, then remove them on the next cleanup run. Avoid submitting secrets or personal data about others.',
      ],
      [
        'Operations and support',
        'We use connection records, IP addresses and technical events to deliver the service, troubleshoot errors and limit abuse. The owner can review signed-in activity, room visits, playback source categories and estimated play time for up to 31 days after last activity. We use Vercel Analytics to understand site usage. Support requests include your selected category, message and any contact details you provide. Requests can be stored and forwarded to the team by email.',
      ],
      [
        'Service providers',
        'Hosting, storage, email, analytics, search and AI providers may process information in other countries. Embedded media and external sites can receive your IP address, browser details and requests under their own policies. We may disclose information when legally required or necessary to address fraud or safety concerns.',
      ],
      [
        'How long data lasts',
        'World invitations and direct messages expire from active view after 24 hours. Cleanup runs separately, and request history can remain. Room and IZO data have separate session and cleanup periods. Account records, support tickets and security records may remain after you leave a room. Clearing browser storage does not erase server records or copies other people saved.',
      ],
      [
        'Your choices and requests',
        'Visit /delete-account to delete your login, World data and linked notification preferences. Linked private IZO history is queued for cleanup. Shared room data and older participant-based chats expire separately. You can control device permissions in your browser and manage storage through the Cookie Policy. Use the Contact us link below to request access, correction, deletion or a copy of your data, or to raise an objection. Include a reply address. We may need to verify your identity. Depending on where you live, you may also contact your local privacy authority.',
      ],
      [
        'Children and updates',
        'If you believe a child has shared personal information without appropriate permission, contact us through the contact page so the team can investigate. We will revise this page as our practices change and update the date above.',
      ],
    ],
  },
  cookies: {
    title: 'Cookie Policy',
    icon: Cookie,
    intro:
      'How INFLIX remembers your sign-in, reconnects you to a room and saves preferences on your device.',
    sections: [
      [
        'Cookies and browser storage',
        'Cookies can travel with requests to a website. Session storage belongs to a browser tab. Local storage can persist across visits on the same browser and device. INFLIX uses these technologies for different parts of the experience.',
      ],
      [
        'Sign-in cookie',
        'The inflix_session cookie identifies your signed-in session. It has a maximum lifetime of 30 days when issued. It is marked HttpOnly so page scripts cannot read it. Signing out clears the cookie. Blocking it can prevent account access and use of INFLIX World.',
      ],
      [
        'Room identity',
        'Session storage uses inflix-identity to keep your guest name and participant credentials available when the tab reloads. Closing the tab normally clears this data, although browser session restoration can bring it back. Mobile browsers save a room code and participant credentials under inflix-mobile-resume in local storage when you switch away. The installed app also refreshes this record while the room is active. Recovery is available for ten minutes after the last save. Leaving the room clears the record. Expired records are removed the next time the app checks them. Clearing storage can affect your ability to rejoin as the same participant.',
      ],
      [
        'Saved preferences',
        'Local storage remembers fullscreen chat visibility in inflix-fullscreen-chat, installation status in inflix-install-done and room appearance choices under inflix:background. These values can remain until you reset the preference, clear site data or your browser removes them.',
      ],
      [
        'Analytics and embedded players',
        'INFLIX uses Vercel Analytics for site usage information. A player you open from another service can use its own cookies or storage to load media, remember preferences or recognize an account. Those providers control their own storage and retention settings.',
      ],
      [
        'Manage your settings',
        'In your browser’s privacy or site settings, find INFLIX under stored site data. You can remove its data, block cookies or limit third-party storage. This can sign you out, reset preferences or interrupt embedded playback. On a shared device, leave the room and sign out before clearing site data.',
      ],
      [
        'Questions and updates',
        'For information about data stored on our servers, read the Privacy Policy. If you notice unexpected storage, use the Contact us link below and include the browser and feature involved. Never send a cookie value, session token or verification code. We update this page when storage practices change.',
      ],
    ],
  },
};

type Page = keyof typeof pages;
const path = location.pathname.replace(/\/$/, '').slice(1);
export const legalPath = (Object.keys(pages) as Page[]).find((key) => key === path);

export function LegalPage({ page }: { page: Page }) {
  const { title, intro, icon: Icon, sections } = pages[page];
  useEffect(() => {
    document.title = title + ' · INFLIX';
    const bar = document.querySelector<HTMLElement>('.site-bar');
    if (bar) return trackHeader(bar);
  }, [title]);
  return (
    <>
    <SiteHeader />
    <div className="legal-page" id="top">
      <main>
        <div className="legal-date">
          <Icon size={17} /> {page === 'licenses' ? 'Acknowledgments' : page === 'copyright' || page === 'delete-account' ? 'INFLIX Support' : 'Updated 26 December 2026'}
        </div>
        <h1>{title}</h1>
        <p className="legal-intro">{intro}</p>
        {page === 'licenses' ? <LicenseList /> : <div className="legal-body">
          <aside>
            <strong>On this page</strong>
            {sections.map(([heading], i) => (
              <a key={heading} href={'#section-' + i}>
                {heading}
              </a>
            ))}
          </aside>
          <article>
            {sections.map(([heading, text], i) => (
              <section key={heading} id={'section-' + i}>
                <h2>{heading}</h2>
                <p>{text}</p>
              </section>
            ))}
            {page === 'delete-account' && <DeleteAccount />}
            {page === 'privacy' && <a href="/delete-account">Delete your INFLIX account</a>}
            {page === 'copyright' && <CopyrightReport />}
            {page === 'terms' && <section>
              <a href="/copyright">Report copyright infringement</a>
              <a href="/licenses">Third-party license notices</a>
            </section>}
            <footer>
              <a className="legal-contact" href="/contact"><MessageCircle size={17} />Contact us</a>
              <a href="#top">
                Back to top <ArrowUp size={15} />
              </a>
            </footer>
          </article>
        </div>}
      </main>
    </div>
    <SiteFooter mobile={window.matchMedia('(max-width: 767px)').matches} />
    </>
  );
}
