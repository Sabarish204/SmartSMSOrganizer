package com.smartsms.organizer

import com.smartsms.organizer.nativeplugins.core.NotificationHelper
import com.smartsms.organizer.nativeplugins.core.ReminderWorker
import com.smartsms.organizer.nativeplugins.core.SmsIncomingHelper
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.util.concurrent.TimeUnit

class NativeHelpersTest {

    @Test
    fun extractsOtpFromCommonPatterns() {
        assertEquals("482913", SmsIncomingHelper.extractOtpHint("482913 is your OTP for online payment."))
        assertEquals("719044", SmsIncomingHelper.extractOtpHint("Your verification code is 719044. Do not share."))
        assertEquals("9042", SmsIncomingHelper.extractOtpHint("Use OTP: 9042 to login."))
    }

    @Test
    fun doesNotFalseMatchPlainAmountsAsOtp() {
        assertNull(SmsIncomingHelper.extractOtpHint("Sent Rs.1,450.00 to Blue Tokai Coffee via UPI."))
    }

    @Test
    fun mapsCategoryToCorrectNotificationChannel() {
        assertEquals(NotificationHelper.CHANNEL_OTP, NotificationHelper.channelForCategory("otp"))
        assertEquals(NotificationHelper.CHANNEL_TRANSACTIONS, NotificationHelper.channelForCategory("transactions"))
        assertEquals(NotificationHelper.CHANNEL_BILLS, NotificationHelper.channelForCategory("bills"))
        assertEquals(NotificationHelper.CHANNEL_PROMOTIONS, NotificationHelper.channelForCategory("promotions"))
        assertEquals(NotificationHelper.CHANNEL_MESSAGES, NotificationHelper.channelForCategory("personal"))
    }

    @Test
    fun calculatesReminderRecurrenceIntervals() {
        assertEquals(TimeUnit.DAYS.toMillis(1), ReminderWorker.nextIntervalMs("daily"))
        assertEquals(TimeUnit.DAYS.toMillis(7), ReminderWorker.nextIntervalMs("weekly"))
        assertEquals(TimeUnit.DAYS.toMillis(30), ReminderWorker.nextIntervalMs("monthly"))
        assertEquals(TimeUnit.DAYS.toMillis(365), ReminderWorker.nextIntervalMs("yearly"))
        assertNull(ReminderWorker.nextIntervalMs(null))
    }
}
