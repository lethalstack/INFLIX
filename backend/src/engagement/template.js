export function escape(text) {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function renderEmail({ category, event, title }, origin, token) {
  const stop = origin + '/api/email?unsubscribe=' + token;
  const copy = {
    posts: [
      '🍿 A seat just opened up',
      'What’s on in World',
      'There’s a new invitation to watch “' + title + '”. Take a look and say hi.',
      'Discover on INFLIX',
      'post',
    ],
    friends: event.startsWith('online:')
      ? [
          'A friend just came online on INFLIX',
          'Catch up in World',
          title +
            ' just came online. Open Connections to say hello or invite them to watch together.',
          'Open Connections',
          'direct',
        ]
      : [
          '🎬 A friend picked something',
          'Better together',
          'One of your connections posted “' + title + '” in INFLIX World.',
          'Explore World',
          'post',
        ],
    digest: event.startsWith('hangout:')
      ? [
          'Make time for a watch party',
          'What are you watching next?',
          'Pick a movie, invite a friend or find an open watch invitation in World.',
          'Explore World',
          'post',
        ]
      : ['Your week on INFLIX', 'This week in World', title, 'Explore World', 'post'],
    invites: event.startsWith('room:')
      ? [
          '👋 You’ve got a room invite',
          'You’re invited',
          'A connection sent you a room invitation. Open your messages to see it.',
          'Open Connections',
          'direct',
        ]
      : [
          '👋 New connection request',
          'Someone wants to connect',
          'You have a request for “' + title + '”. Check Requests in INFLIX World.',
          'View requests',
          'requests',
        ],
  };
  const [subject, heading, body, cta, target] = copy[category];
  const url = origin + '/#alert-' + target;
  return {
    subject,
    headers: {
      'List-Unsubscribe': '<' + stop + '>',
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    },
    text:
      'INFLIX\n\n' +
      heading +
      '\n' +
      body +
      '\n' +
      cta +
      ' ' +
      url +
      '\n\nUnsubscribe from these emails ' +
      stop,
    html: `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head>
    <body style="margin:0;background:#08090c;color:#fafafa;font-family:Arial,sans-serif">
    <table role="presentation" width="100%" bgcolor="#08090c"><tr><td align="center" style="padding:36px 14px">
    <table role="presentation" width="100%" bgcolor="#15161c" style="max-width:520px;border-radius:22px;border:1px solid #292a31">
    <tr><td style="padding:32px 24px;color:#fff"><img src="${origin}/icon-192.png" width="32" height="32" alt="" style="vertical-align:middle;border-radius:8px"> <b style="letter-spacing:5px;font-size:14px">INFLIX</b>
    <h1 style="margin:32px 0 12px;font-size:28px">${heading}</h1>
    <p style="font-size:16px;line-height:1.55;color:#d3d3dd;overflow-wrap:anywhere">${escape(body)}</p>
    <a href="${url}" style="margin:10px 0 28px;display:inline-block;background:#ed1739;border-radius:32px;padding:14px 22px;color:white;text-decoration:none;font-weight:bold">${cta}</a>
    <div style="border-top:1px solid #303139;padding-top:18px;font-size:13px;color:#b5b6c0">You enabled these updates on INFLIX.<br><a style="color:#ddd" href="${stop}">Unsubscribe from this type of email</a></div>
    </td></tr></table></td></tr></table></body></html>`,
  };
}
