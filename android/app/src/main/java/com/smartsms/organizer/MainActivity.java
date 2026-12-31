package com.smartsms.organizer;

import android.content.Intent;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;
import com.smartsms.organizer.nativeplugins.AppUpdaterPlugin;
import com.smartsms.organizer.nativeplugins.DeviceInfoPlugin;
import com.smartsms.organizer.nativeplugins.GoogleAuthPlugin;
import com.smartsms.organizer.nativeplugins.MediaPickerPlugin;
import com.smartsms.organizer.nativeplugins.NotificationPlugin;
import com.smartsms.organizer.nativeplugins.SecureStoragePlugin;
import com.smartsms.organizer.nativeplugins.SmsReaderPlugin;
import com.smartsms.organizer.nativeplugins.SmsReceiverPlugin;
import com.smartsms.organizer.nativeplugins.SmsRestorePlugin;
import com.smartsms.organizer.nativeplugins.SmsRolePlugin;
import com.smartsms.organizer.nativeplugins.SmsSenderPlugin;
import com.smartsms.organizer.nativeplugins.core.NotificationHelper;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(SmsReaderPlugin.class);
        registerPlugin(SmsReceiverPlugin.class);
        registerPlugin(SmsSenderPlugin.class);
        registerPlugin(SmsRolePlugin.class);
        registerPlugin(SmsRestorePlugin.class);
        registerPlugin(NotificationPlugin.class);
        registerPlugin(SecureStoragePlugin.class);
        registerPlugin(DeviceInfoPlugin.class);
        registerPlugin(MediaPickerPlugin.class);
        registerPlugin(GoogleAuthPlugin.class);
        registerPlugin(AppUpdaterPlugin.class);
        super.onCreate(savedInstanceState);
        handleNotificationIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleNotificationIntent(intent);
    }

    private void handleNotificationIntent(Intent intent) {
        if (intent == null) return;
        String sender = intent.getStringExtra(NotificationHelper.EXTRA_SENDER_ADDRESS);
        int convId = intent.getIntExtra(NotificationHelper.EXTRA_CONVERSATION_ID, 0);
        if ((sender != null && !sender.isEmpty()) || convId > 0) {
            NotificationPlugin.dispatchNotificationOpen(sender, convId);
            intent.removeExtra(NotificationHelper.EXTRA_SENDER_ADDRESS);
            intent.removeExtra(NotificationHelper.EXTRA_CONVERSATION_ID);
            intent.removeExtra(NotificationHelper.EXTRA_NOTIFICATION_ID);
        }
    }
}
