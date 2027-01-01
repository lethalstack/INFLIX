import messageEmojis from '../../../shared/messageReactions.json' with { type: 'json' };
import { prohibited } from '../safety.js';
import { queueWorld, queueOnline, queueParty } from '../push.js';
import { validPoster, validVideoCover } from './posters.js';
import { randomUUID } from 'node:crypto';
import { getAuthDb } from '../database/db.js';

const regions = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });
const day = 86400000;
export class WorldError extends Error {}
function requireValue(value, message = 'This item is no longer available.') {
  if (!value) throw new WorldError(message);
}
function hasContact(text) {
  return /@|https?:|www\.|(?:\+?\d[ .()-]*){8}/i.test(text.normalize('NFKC'));
}
function field(value, max, optional = false, personal = false) {
  const text = typeof value === 'string' ? value.trim() : '';
  requireValue(
    (optional || text) && [...text].length <= max && !text.includes('\0'),
    'Check the length of your entry.',
  );
  requireValue(!prohibited(text), 'This content is not allowed.');
  if (!personal) requireValue(!hasContact(text), 'Share contact details only in private chat.');
  return text;
}
function image(value) {
  if (!value) return null;
  requireValue(
    typeof value === 'string' &&
      value.length < 120000 &&
      /^data:image\/jpeg;base64,\/9j\/[a-z0-9+/]+=*$/i.test(value),
    'Choose a smaller photo.',
  );
  return value;
}
const active = 'closed=0 AND expires_at>?';
export async function worldAction(user, input, clock = Date.now) {
  const { action, id = '' } = input;
  requireValue(typeof id === 'string' && id.length <= 80);
  const db = getAuthDb();
  const tx = await db.transaction(['view','unread'].includes(action) ? 'read' : 'write');
  const now = clock();
  const run = (sql, ...args) => tx.execute({ sql, args });
  const rows = async (...args) => (await run(...args)).rows;
  const one = async (...args) => (await rows(...args))[0];
  const changed = async (...args) => requireValue((await run(...args)).rowsAffected);
  const result = { now };
  const member = async () => {
    const pair = await one(
      'SELECT a,b FROM world_connections WHERE id=? AND active=1 AND ? IN (a,b)',
      id,
      user,
    );
    requireValue(pair);
    if (action !== 'view') result.audience = { users: [pair.a, pair.b] };
  };
  try {
    requireValue(!await one('SELECT 1 FROM world_suspensions WHERE account=?',user),'World access suspended. Contact us to appeal.');
    if (['save','profile','send'].includes(action)) {
      if(input.acceptTerms === true) await run('INSERT OR IGNORE INTO world_terms VALUES(?,?)',user,now);
      requireValue(await one('SELECT 1 FROM world_terms WHERE account=?',user),'Accept the Terms of Service before sharing.');
    }
    switch (action) {
      case 'unblock':
        await changed('DELETE FROM world_blocks WHERE blocker=? AND blocked=?', user, id);
        result.audience = { users: [user], sections: ['My Profile', 'Discovery'] };
        break;
      case 'block':
        requireValue(id !== user && await one('SELECT 1 FROM auth_users WHERE id=?',id));
        await run('INSERT OR IGNORE INTO world_blocks VALUES(?,?)',user,id);
        await run('UPDATE world_connections SET active=0 WHERE ? IN(a,b) AND ? IN(a,b)',user,id);
        await run(`UPDATE world_requests SET status='Cancelled' WHERE status='Pending' AND
          ((sender=? AND post IN(SELECT id FROM world_posts WHERE owner=?)) OR
           (sender=? AND post IN(SELECT id FROM world_posts WHERE owner=?)))`,user,id,id,user);
        result.audience={users:[user,id]};
        break;
      case 'report': {
        const evidence=input.kind==='post'
          ? await one('SELECT owner AS target,title,invitation FROM world_posts WHERE id=? AND owner<>? AND closed=0 AND expires_at>?',id,user,now)
          : input.kind==='message'
          ? await one('SELECT sender AS target,body FROM world_messages m JOIN world_connections c ON m.connection=c.id WHERE m.id=? AND sender<>? AND ? IN(c.a,c.b) AND m.expires_at>?',id,user,user,now)
          : await one('SELECT id AS target,display_name FROM auth_users WHERE id=? AND id<>?',id,user);
        requireValue(evidence);
        const reason=String(input.reason||'').trim().slice(0,300);
        requireValue(reason,'Add a reason.');
        await run("INSERT INTO feedback(id,category,message,created_at) VALUES(?,'other',?,?)",randomUUID(),
          '[World report] '+JSON.stringify({kind:input.kind,id,evidence,reason}),Math.floor(now/1000));
        break;
      }
      case 'unread': {
        const unread = await one(`SELECT count(*) AS total, min(m.expires_at) AS expiry,
          CASE WHEN count(distinct m.connection)=1 THEN min(m.connection) END AS thread
          FROM world_messages m JOIN world_connections c ON c.id=m.connection
          WHERE c.active=1 AND ? IN (c.a,c.b) AND m.sender<>? AND m.expires_at>?
          AND NOT EXISTS(SELECT 1 FROM world_reads r WHERE r.message=m.id)`, user, user, now);
        result.unread = unread.total;
        const requests = await one(`SELECT count(CASE WHEN p.owner=? THEN 1 END) AS incoming,
          count(CASE WHEN r.sender=? THEN 1 END) AS outgoing, min(p.expires_at) AS expiry
          FROM world_requests r JOIN world_posts p ON p.id=r.post
          WHERE (p.owner=? OR r.sender=?) AND r.status='Pending' AND p.closed=0 AND p.expires_at>?
          AND NOT EXISTS (SELECT 1 FROM world_request_history_hidden h WHERE h.user=? AND h.request=r.id)`,
          user, user, user, user, now, user);
        result.incoming = requests.incoming;
        result.outgoing = requests.outgoing;
        result.expiry = unread.expiry && requests.expiry
          ? Math.min(unread.expiry, requests.expiry) : unread.expiry ?? requests.expiry;
        result.thread = unread.thread;
        break;
      }
      case 'party':
        await queueParty(run, user, input.receipt, now);
        break;
      case 'heartbeat': {
        const before = await one('SELECT visible,seen FROM world_profiles WHERE user=?', user);
        if (before?.visible && now - before.seen >= 90000) {
          result.audience = {};
          await queueOnline(run, user, now, before.seen);
        }
        await run(
          'INSERT INTO world_profiles(user,seen) VALUES(?,?) ON CONFLICT(user) DO UPDATE SET seen=excluded.seen',
          user,
          now,
        );
        break;
      }
      case 'profile': {
        result.audience = {};
        const details = { name: field(input.name, 40) };
        for (const key of ['bio', 'preferences', 'languages', 'genres', 'favourites'])
          details[key] = field(input[key], 160, true);
        for (const key of ['social', 'social2']) {
          const link = field(input[key], 300, true, true);
          if (!link) continue;
          const url = URL.canParse(link) && new URL(link);
          requireValue(url && url.protocol === 'https:' && !url.username && !url.password && url.href.length <= 300,
            'Enter a valid https:// profile link.');
          details[key] = url.href;
        }
        details.country = field(input.country, 2, true).toUpperCase();
        requireValue(
          !details.country || (/^[A-Z]{2}$/.test(details.country) && regions.of(details.country)),
          'Choose a country.',
        );
        await run(
          `INSERT INTO world_profiles(user,details,photo,visible,seen) VALUES(?,?,?,?,?)
          ON CONFLICT(user) DO UPDATE SET details=excluded.details,photo=excluded.photo,visible=excluded.visible,seen=excluded.seen`,
          user,
          JSON.stringify(details),
          image(input.photo),
          Number(input.visible === true),
          now,
        );
        break;
      }
      case 'save': {
        result.audience = { sections: ['Discovery', 'My Posts'] };
        const title = field(input.title, 100);
        const video = input.video === '1';
        const values = [
          title,
          field(input.genre, 40),
          field(input.language, 40),
          field(input.invitation, 200),
          field(input.preferred, 60, true),
          (video ? validVideoCover : validPoster)(input.poster) ? input.poster : image(input.poster),
          Number(video),
        ];
        const posts = await rows(
          'SELECT id,title,video FROM world_posts WHERE owner=? AND ' + active,
          user,
          now,
        );
        const normalize = (s) => s.normalize('NFKC').replace(/\s+/g, ' ').toLowerCase();
        requireValue(
          !posts.some((p) => p.id !== id && normalize(p.title) === normalize(title)),
          'You already have an invitation for this title.',
        );
        if (id) {
          const old = posts.find((p) => p.id === id);
          requireValue(old && old.video === Number(video) && old.title === title, 'Close this invitation to change the title.');
          await changed(
            'UPDATE world_posts SET title=?,genre=?,language=?,invitation=?,preferred=?,poster=?,video=? WHERE id=? AND owner=?',
            ...values,
            id,
            user,
          );
        } else {
          requireValue(posts.length < 5, 'Close an invitation first. You can have five active posts.');
          const postId = randomUUID();
          await run(
            'INSERT INTO world_posts(id,owner,title,genre,language,invitation,preferred,poster,video,created_at,expires_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
            postId,
            user,
            ...values,
            now,
            now + day,
          );
          await queueWorld(run, user, { kind: 'post', id: postId }, null, now);
        }
        break;
      }
      case 'close':
        result.audience = { sections: ['Discovery', 'Requests', 'My Posts'] };
        await changed(
          'UPDATE world_posts SET closed=1 WHERE id=? AND owner=? AND ' + active,
          id,
          user,
          now,
        );
        await run("UPDATE world_requests SET status='Expired' WHERE post=? AND status='Pending'", id);
        break;
      case 'hide':
      case 'interest': {
        const post = await one(
          'SELECT owner FROM world_posts WHERE id=? AND owner<>? AND ' + active,
          id,
          user,
          now,
        );
        requireValue(post);
        requireValue(!await one('SELECT 1 FROM world_blocks WHERE ? IN(blocker,blocked) AND ? IN(blocker,blocked)',user,post.owner));
        result.audience = { users: action === 'hide' ? [user] : [user, post.owner] };
        if (action === 'hide') await run('INSERT OR IGNORE INTO world_hidden VALUES(?,?)', user, id);
        else {
          requireValue(
            !(await one(
              "SELECT id FROM world_requests WHERE post=? AND sender=? AND status='Pending'",
              id,
              user,
            )),
            'Request already sent.',
          );
          requireValue(
            !(await one(
              'SELECT id FROM world_connections WHERE active=1 AND a=? AND b=?',
              ...[user, post.owner].sort(),
            )),
            'You are already connected.',
          );
          await run("INSERT INTO world_requests VALUES(?,?,?,'Pending',?)", randomUUID(), id, user, now);
        }
        break;
      }
      case 'clearRequests': {
        requireValue(['incoming', 'outgoing', 'both'].includes(input.scope));
        await run(
          `INSERT OR IGNORE INTO world_request_history_hidden(user,request)
           SELECT ?,r.id FROM world_requests r JOIN world_posts p ON p.id=r.post
           WHERE (p.owner=? AND ?<>'outgoing') OR (r.sender=? AND ?<>'incoming')`,
          user, user, input.scope, user, input.scope,
        );
        result.audience = { users: [user], sections: ['Requests'] };
        break;
      }
      case 'accept':
      case 'decline':
      case 'cancel': {
        const req = await one(
          `SELECT sender,owner,title FROM world_requests r JOIN world_posts p ON p.id=r.post
          WHERE r.id=? AND status='Pending' AND ` + active,
          id,
          now,
        );
        requireValue(req && (action === 'cancel' ? req.sender : req.owner) === user);
        result.audience = { users: [req.owner, req.sender] };
        if (action === 'accept') {
          await changed(
            'INSERT OR IGNORE INTO world_connections(id,a,b,title) VALUES(?,?,?,?)',
            id,
            ...[user, req.sender].sort(),
            req.title,
          );
        }
        await changed(
          'UPDATE world_requests SET status=? WHERE id=?',
          { accept: 'Accepted', decline: 'Declined', cancel: 'Cancelled' }[action],
          id,
        );
        break;
      }
      case 'remove':
        await member();
        await run('UPDATE world_connections SET active=0 WHERE id=?', id);
        await run('DELETE FROM world_messages WHERE connection=?', id);
        break;
      case 'read': {
        await member();
        requireValue(typeof input.through === 'string');
        const marked = await run(
          `INSERT OR IGNORE INTO world_reads(message)
           SELECT id FROM world_messages WHERE connection=? AND sender<>? AND expires_at>?
           AND rowid <= (SELECT rowid FROM world_messages WHERE connection=? AND id=?)`,
          id,
          user,
          now,
          id,
          input.through,
        );
        result.audience = marked.rowsAffected ? { users: [user], sections: ['Connections'] } : undefined;
        break;
      }
      case 'clearChat': {
        await member();
        await run(`INSERT OR IGNORE INTO world_message_hidden(user,message)
          SELECT ?,id FROM world_messages WHERE connection=? AND expires_at>?`, user,id,now);
        await run(`INSERT OR IGNORE INTO world_reads(message)
          SELECT id FROM world_messages WHERE connection=? AND sender<>? AND expires_at>?`, id,user,now);
        result.audience = {users:[user], sections:['Connections']};
        break;
      }
      case 'react': {
        await member();
        requireValue(typeof input.messageId === 'string' && (input.emoji === null || messageEmojis.includes(input.emoji)));
        const row = await one('SELECT reactions FROM world_messages WHERE id=? AND connection=? AND expires_at>? AND NOT EXISTS (SELECT 1 FROM world_message_hidden WHERE message=world_messages.id AND user=?)',
          input.messageId, id, now, user);
        requireValue(row, 'This message is no longer available.');
        const reactions = JSON.parse(row.reactions);
        if (input.emoji === null) delete reactions[user];
        else reactions[user] = input.emoji;
        await changed('UPDATE world_messages SET reactions=? WHERE id=? AND connection=?',
          JSON.stringify(reactions), input.messageId, id);
        break;
      }
      case 'send': {
        await member();
        if (input.nonce !== undefined)
          requireValue(typeof input.nonce === 'string' && /^[a-f0-9-]{36}$/i.test(input.nonce));
        const room = input.room || null;
        requireValue(!room || (typeof room === 'string' && /^[A-Z0-9]{6}$/.test(room)));
        const messageId = input.nonce ? user + ':' + input.nonce : randomUUID();
        await run(
          'INSERT INTO world_messages(id,connection,sender,body,room,created_at,expires_at) VALUES(?,?,?,?,?,?,?)',
          messageId,
          id,
          user,
          room ? 'Join my watch room' : field(input.body, 1500, false, true),
          room,
          now,
          now + day,
        );
        const recipient = result.audience.users.find(id => id !== user);
        await queueWorld(run, user, {
          kind: 'direct', id: messageId, title: '💬 INFLIX World',
          body: room ? 'A connection invited you to watch together 🍿' : 'You have a new message in Connections.',
        }, recipient, now);
        break;
      }
      case 'view': {
        const { section } = input;
        const ids = new Set([user]);
        const offset = Number.isSafeInteger(input.offset) && input.offset > 0 ? input.offset : 0;
        if (section === 'Discovery' || section === 'My Posts') {
          const mine = section === 'My Posts';
          const search = !mine && typeof input.search === 'string' ? input.search.trim().slice(0, 100) : '';

          result.posts = await rows(
            `SELECT p.*,
            (SELECT count(*) FROM world_requests WHERE post=p.id AND status='Pending' AND (sender=? OR p.owner=?)) AS pending,
            EXISTS(SELECT 1 FROM world_connections WHERE active=1 AND ? IN(a,b) AND p.owner IN(a,b)) AS connected
            FROM world_posts p WHERE ${active} AND owner${mine ? '=' : '<>'}? AND NOT EXISTS(SELECT 1 FROM world_hidden WHERE user=? AND post=p.id)
            AND NOT EXISTS(SELECT 1 FROM world_blocks WHERE p.owner IN(blocker,blocked) AND ? IN(blocker,blocked))
            ${search ? 'AND instr(lower(p.title), lower(?)) > 0' : ''}
            ORDER BY created_at DESC,id LIMIT 13 OFFSET ?`,
            user,
            user,
            user,
            now,
            user,
            user,
            user,
            ...(search ? [search] : []),
            offset,
          );
          result.more = result.posts.length > 12;
          result.posts = result.posts.slice(0, 12).filter(p=>!prohibited([p.title,p.invitation,p.poster]));
          result.posts.forEach((p) => ids.add(p.owner));
        } else if (section === 'Requests') {
          result.requests = await rows(
            `SELECT r.id,r.sender,p.owner,p.title,p.expires_at,
            CASE WHEN status='Pending' AND (closed=1 OR expires_at<=?) THEN 'Expired' ELSE status END status
            FROM world_requests r JOIN world_posts p ON p.id=r.post WHERE ${input.sent === true ? 'sender' : 'owner'}=?
            AND NOT EXISTS (SELECT 1 FROM world_request_history_hidden h WHERE h.user=? AND h.request=r.id)
            AND NOT EXISTS(SELECT 1 FROM world_blocks WHERE r.sender IN(blocker,blocked) AND p.owner IN(blocker,blocked))
            ORDER BY r.created_at DESC,r.id LIMIT 13 OFFSET ?`,
            now,
            user,
            user,
            offset,
          );
          result.more = result.requests.length > 12;
          result.requests = result.requests.slice(0, 12);
          result.requests.forEach((r) => ids.add(r.owner === user ? r.sender : r.owner));
        } else if (section === 'Connections') {
          result.connections = await rows(
            `SELECT c.id,c.title,CASE WHEN c.a=? THEN c.b ELSE c.a END partner,
              m.body AS preview,m.created_at AS activity,m.sender AS author,
              (SELECT count(*) FROM world_messages incoming
                WHERE incoming.connection=c.id AND incoming.sender<>? AND incoming.expires_at>?
                AND NOT EXISTS(SELECT 1 FROM world_reads WHERE message=incoming.id)) AS unread
             FROM world_connections c LEFT JOIN world_messages m ON m.id=(
               SELECT id FROM world_messages WHERE connection=c.id AND expires_at>?
               AND NOT EXISTS (SELECT 1 FROM world_message_hidden WHERE message=world_messages.id AND user=?)
               ORDER BY created_at DESC,rowid DESC LIMIT 1)
             WHERE c.active=1 AND ? IN(c.a,c.b) AND (length(?)=0 OR c.id=?)
             ORDER BY activity DESC,c.rowid DESC LIMIT 13 OFFSET ?`,
            user,
            user,
            now,
            now,
            user,
            user,
            id,
            id,
            id ? 0 : offset,
          );
          result.more = result.connections.length > 12;
          result.connections = result.connections.slice(0, 12);
          result.connections.forEach((c) => ids.add(c.partner));
          if (id && result.connections.some((c) => c.id === id)) {
            await member();
            result.messages = await rows(
              'SELECT * FROM world_messages WHERE connection=? AND expires_at>? AND NOT EXISTS (SELECT 1 FROM world_message_hidden WHERE message=world_messages.id AND user=?) ORDER BY created_at DESC,rowid DESC LIMIT 101 OFFSET ?',
              id,
              now,
              user,
              offset,
            );
            result.more = result.messages.length > 100;
            result.messages = result.messages.slice(0, 100).reverse().map(m => ({...m, reactions: JSON.parse(m.reactions)}));
          }
        } else {
          requireValue(section === 'My Profile');
          result.blocked = (await rows(`SELECT u.id,u.display_name FROM world_blocks b
            JOIN auth_users u ON u.id=b.blocked WHERE b.blocker=? AND u.deleted_at IS NULL
            ORDER BY u.display_name`, user)).map(({id,display_name:name}) => ({
              id, name: !name || hasContact(name) || prohibited(name) ? 'Viewer' : name,
            }));
        }
        result.people = {};
        for (const row of await rows(
          `SELECT u.id,u.display_name,u.avatar_url,p.*,
            (SELECT c.id FROM world_connections c WHERE c.active=1 AND
              ((c.a=? AND c.b=u.id) OR (c.b=? AND c.a=u.id)) LIMIT 1) AS connection_id
          FROM auth_users u LEFT JOIN world_profiles p ON p.user=u.id
          WHERE u.deleted_at IS NULL AND u.id IN (${Array.from(ids, () => '?').join(',')})`,
          user, user, ...ids,
        )) {
          const details = JSON.parse(row.details || '{}');
          for(const key of Object.keys(details)) if(prohibited(details[key]))delete details[key];
          result.people[row.id] = {
            ...details,
            connectionId: row.connection_id || undefined,
            name: details.name || (hasContact(row.display_name) ? 'Viewer' : prohibited(row.display_name) ? 'Viewer' : row.display_name),
            photo: row.photo,
            avatar: row.avatar_url,
            visible: !!row.visible,
            seen: row.visible ? row.seen : null,
          };
        }
        break;
      }
      default:
        throw new WorldError('Unknown action.');
    }
    await tx.commit();
    return result;
  } finally {
    tx.close();
  }
}

export async function cleanWorld(now = Date.now()) {
  await getAuthDb().batch(
    [
      { sql: 'DELETE FROM auth_rate_limits WHERE expires_at<=?', args: [Math.floor(now/1000)] },
      { sql: "DELETE FROM feedback WHERE (message LIKE '[World report] %' OR message LIKE '[IZO report] %') AND created_at<=?", args: [Math.floor((now-90*day)/1000)] },
      { sql: 'DELETE FROM world_messages WHERE expires_at<=?', args: [now] },
      {
        sql: "UPDATE world_requests SET status='Expired' WHERE status='Pending' AND post IN (SELECT id FROM world_posts WHERE expires_at<=?)",
        args: [now],
      },
      {
        sql: "UPDATE world_posts SET poster=NULL,invitation='—',closed=1 WHERE (expires_at<=? OR closed=1) AND invitation<>'—'",
        args: [now],
      },
    ],
    'write',
  );
}
