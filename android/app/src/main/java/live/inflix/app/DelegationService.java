package live.inflix.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;

public class DelegationService extends com.google.androidbrowserhelper.trusted.DelegationService {
    private static final String CHANNEL = "inflix_alerts";

    @Override
    public boolean onAreNotificationsEnabled(String channelName) {
        if (!super.onAreNotificationsEnabled(channelName)) return false;
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return true;
        NotificationChannel channel = getSystemService(NotificationManager.class)
                .getNotificationChannel(CHANNEL);
        return channel == null || channel.getImportance() != NotificationManager.IMPORTANCE_NONE;
    }

    @Override
    public boolean onNotifyNotificationWithChannel(String tag, int id,
            Notification notification, String channelName) {
        if (!onAreNotificationsEnabled(channelName)) return false;
        Uri sound = Uri.parse("android.resource://" + getPackageName() + "/raw/inflix_chime");
        Notification.Builder builder = Notification.Builder.recoverBuilder(this, notification);
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            // Set the default once. Android retains subsequent sound and mute choices.
            if (manager.getNotificationChannel(CHANNEL) == null) {
                NotificationChannel channel = new NotificationChannel(CHANNEL,
                        "INFLIX alerts", NotificationManager.IMPORTANCE_DEFAULT);
                channel.setSound(sound, new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
                manager.createNotificationChannel(channel);
            }
            builder.setChannelId(CHANNEL);
        } else {
            builder.setSound(sound);
        }
        manager.notify(tag, id, builder.build());
        return true;
    }
}
