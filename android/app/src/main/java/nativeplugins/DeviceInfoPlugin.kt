package com.smartsms.organizer.nativeplugins

import android.content.Intent
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import android.telephony.TelephonyManager
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

@CapacitorPlugin(name = "DeviceInfo")
class DeviceInfoPlugin : Plugin() {

    @PluginMethod
    fun getInfo(call: PluginCall) {
        val pkgInfo = context.packageManager.getPackageInfo(context.packageName, 0)
        val power = context.getSystemService(PowerManager::class.java)
        val telephony = context.getSystemService(TelephonyManager::class.java)
        val simCount = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            telephony?.activeModemCount ?: 1
        } else {
            @Suppress("DEPRECATION")
            telephony?.phoneCount ?: 1
        }
        val versionCode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            pkgInfo.longVersionCode.toString()
        } else {
            @Suppress("DEPRECATION")
            pkgInfo.versionCode.toString()
        }

        call.resolve(JSObject().apply {
            put("manufacturer", Build.MANUFACTURER ?: "unknown")
            put("model", Build.MODEL ?: "unknown")
            put("androidVersion", Build.VERSION.RELEASE ?: "unknown")
            put("sdkInt", Build.VERSION.SDK_INT)
            put("appVersion", pkgInfo.versionName ?: "1.0")
            put("appBuild", versionCode)
            put("isBatteryOptimizationIgnored", power?.isIgnoringBatteryOptimizations(context.packageName) == true)
            put("hasDualSim", simCount > 1)
            put("supportsDynamicColor", Build.VERSION.SDK_INT >= Build.VERSION_CODES.S)
        })
    }

    @PluginMethod
    fun requestIgnoreBatteryOptimization(call: PluginCall) {
        try {
            val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                data = Uri.parse("package:${context.packageName}")
                flags = Intent.FLAG_ACTIVITY_NEW_TASK
            }
            context.startActivity(intent)
            call.resolve(JSObject().apply { put("opened", true) })
        } catch (e: Exception) {
            call.reject("Unable to open battery settings", "PLATFORM_ERROR", e)
        }
    }

    @PluginMethod
    fun getNetworkType(call: PluginCall) {
        val cm = context.getSystemService(ConnectivityManager::class.java)
        val network = cm?.activeNetwork
        val caps = if (network != null) cm.getNetworkCapabilities(network) else null
        val connected = caps?.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) == true
        val isWifi = caps?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) == true
        call.resolve(JSObject().apply {
            put("connected", connected)
            put("isWifi", isWifi)
        })
    }
}
