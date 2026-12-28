package com.smartsms.organizer.nativeplugins

import android.app.Activity
import android.app.role.RoleManager
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.provider.Telephony
import androidx.activity.result.ActivityResult
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import com.smartsms.organizer.nativeplugins.core.SmsRoleHelper

@CapacitorPlugin(name = "SmsRole")
class SmsRolePlugin : Plugin() {

    @PluginMethod
    fun getRoleStatus(call: PluginCall) {
        call.resolve(JSObject().apply {
            put("isAvailable", SmsRoleHelper.isRoleAvailable(context))
            put("isDefaultSmsApp", SmsRoleHelper.isDefaultSmsApp(context))
            SmsRoleHelper.currentDefaultPackage(context)?.let { put("currentDefaultPackage", it) }
        })
    }

    @PluginMethod
    fun requestDefaultSmsRole(call: PluginCall) {
        if (SmsRoleHelper.isDefaultSmsApp(context)) {
            call.resolve(JSObject().apply { put("granted", true) })
            return
        }
        try {
            val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val roleManager = context.getSystemService(RoleManager::class.java)
                if (roleManager == null || !roleManager.isRoleAvailable(RoleManager.ROLE_SMS)) {
                    call.reject("Default SMS role is not available on this device", "PLATFORM_ERROR")
                    return
                }
                roleManager.createRequestRoleIntent(RoleManager.ROLE_SMS)
            } else {
                Intent(Telephony.Sms.Intents.ACTION_CHANGE_DEFAULT).apply {
                    putExtra(Telephony.Sms.Intents.EXTRA_PACKAGE_NAME, context.packageName)
                }
            }
            startActivityForResult(call, intent, "handleRoleResult")
        } catch (e: Exception) {
            call.reject("Unable to launch default SMS role prompt", "PLATFORM_ERROR", e)
        }
    }

    @ActivityCallback
    private fun handleRoleResult(call: PluginCall?, result: ActivityResult) {
        val granted = result.resultCode == Activity.RESULT_OK || SmsRoleHelper.isDefaultSmsApp(context)
        call?.resolve(JSObject().apply { put("granted", granted) })
    }

    @PluginMethod
    fun openDefaultAppsSettings(call: PluginCall) {
        try {
            val intent = Intent(Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK
            }
            context.startActivity(intent)
            call.resolve()
        } catch (e: Exception) {
            call.reject("Unable to open default apps settings", "PLATFORM_ERROR", e)
        }
    }

    @PluginMethod
    fun openAppSettings(call: PluginCall) {
        try {
            val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                data = Uri.fromParts("package", context.packageName, null)
                flags = Intent.FLAG_ACTIVITY_NEW_TASK
            }
            context.startActivity(intent)
            call.resolve()
        } catch (e: Exception) {
            call.reject("Unable to open app settings", "PLATFORM_ERROR", e)
        }
    }
}
