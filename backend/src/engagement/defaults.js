// Only call inside the transaction that first verifies an account.
// A missing row after verification can represent a deliberate unsubscribe.
export function initializeEmailNotifications(tx, user) {
  return tx.execute({
    sql: `INSERT INTO email_preferences(user,category,since,stop_token)
          SELECT ?,category,?,lower(hex(randomblob(32)))
          FROM (SELECT 'posts' AS category UNION ALL SELECT 'invites'
                UNION ALL SELECT 'friends' UNION ALL SELECT 'digest')
          WHERE NOT EXISTS (SELECT 1 FROM email_preferences WHERE user=?)
            AND NOT EXISTS (SELECT 1 FROM email_suppressions WHERE user=?)`,
    args: [user, Date.now(), user, user],
  });
}
