package com.smartsms.organizer;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;
import com.smartsms.organizer.nativeplugins.DeviceInfoPlugin;
import com.smartsms.organizer.nativeplugins.MediaPickerPlugin;
import com.smartsms.organizer.nativeplugins.NotificationPlugin;
import com.smartsms.organizer.nativeplugins.SecureStoragePlugin;
import com.smartsms.organizer.nativeplugins.SmsReaderPlugin;
import com.smartsms.organizer.nativeplugins.SmsReceiverPlugin;
import com.smartsms.organizer.nativeplugins.SmsRestorePlugin;
import com.smartsms.organizer.nativeplugins.SmsRolePlugin;
import com.smartsms.organizer.nativeplugins.SmsSenderPlugin;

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
        super.onCreate(savedInstanceState);
    }
}
