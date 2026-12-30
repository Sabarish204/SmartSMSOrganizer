package com.smartsms.organizer.nativeplugins

import android.app.Activity
import android.content.Intent
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.IntentSenderRequest
import androidx.activity.result.contract.ActivityResultContracts
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.google.android.gms.auth.api.identity.AuthorizationRequest
import com.google.android.gms.auth.api.identity.Identity
import com.google.android.gms.common.api.Scope

/**
 * Native 1-tap Google Drive authorization using Play Services AuthorizationClient.
 * Bound to package name `com.smartsms.organizer` + release keystore SHA-1 in Google Cloud Console.
 * Uses strictly the least-privilege `drive.appdata` scope — zero client_secret, zero token logging.
 */
@CapacitorPlugin(name = "GoogleAuth")
class GoogleAuthPlugin : Plugin() {
    companion object {
        private const val DRIVE_APP_DATA_SCOPE = "https://www.googleapis.com/auth/drive.appdata"
    }

    private var authLauncher: ActivityResultLauncher<IntentSenderRequest>? = null
    private var pendingCall: PluginCall? = null

    override fun load() {
        super.load()
        val host = activity ?: return
        authLauncher = host.activityResultRegistry.register(
            "smartsms_google_auth",
            ActivityResultContracts.StartIntentSenderForResult()
        ) { result ->
            val call = pendingCall ?: return@register
            pendingCall = null

            if (result.resultCode != Activity.RESULT_OK || result.data == null) {
                call.reject("Google sign-in cancelled", "CANCELLED")
                return@register
            }
            handleAuthIntentResult(call, result.data!!)
        }
    }

    override fun handleOnDestroy() {
        authLauncher?.unregister()
        authLauncher = null
        pendingCall = null
        super.handleOnDestroy()
    }

    private fun buildRequest(): AuthorizationRequest =
        AuthorizationRequest.builder()
            .setRequestedScopes(listOf(Scope(DRIVE_APP_DATA_SCOPE)))
            .build()

    @PluginMethod
    fun authorize(call: PluginCall) {
        val host = activity ?: run {
            call.reject("Activity unavailable", "NO_ACTIVITY")
            return
        }
        Identity.getAuthorizationClient(host)
            .authorize(buildRequest())
            .addOnSuccessListener { result ->
                if (result.hasResolution()) {
                    val intentSender = result.pendingIntent?.intentSender
                    val launcher = authLauncher
                    if (intentSender == null || launcher == null) {
                        call.reject("Unable to open Google account picker", "RESOLUTION_ERROR")
                        return@addOnSuccessListener
                    }
                    pendingCall = call
                    try {
                        launcher.launch(IntentSenderRequest.Builder(intentSender).build())
                    } catch (e: Exception) {
                        pendingCall = null
                        call.reject("Failed to launch Google authorization", "LAUNCH_ERROR", e)
                    }
                } else {
                    val token = result.accessToken
                    if (token.isNullOrBlank()) {
                        call.reject("No access token returned", "EMPTY_TOKEN")
                    } else {
                        resolveToken(call, token)
                    }
                }
            }
            .addOnFailureListener { err ->
                call.reject(
                    err.localizedMessage ?: "Google Drive authorization failed",
                    "AUTH_FAILED",
                    err
                )
            }
    }

    @PluginMethod
    fun getAccessTokenSilent(call: PluginCall) {
        val host = activity ?: run {
            call.reject("Activity unavailable", "NO_ACTIVITY")
            return
        }
        Identity.getAuthorizationClient(host)
            .authorize(buildRequest())
            .addOnSuccessListener { result ->
                if (result.hasResolution()) {
                    call.reject("Reconnect Google Drive to refresh access", "AUTH_REQUIRED")
                } else {
                    val token = result.accessToken
                    if (token.isNullOrBlank()) {
                        call.reject("No access token available", "AUTH_REQUIRED")
                    } else {
                        resolveToken(call, token)
                    }
                }
            }
            .addOnFailureListener { err ->
                call.reject(
                    err.localizedMessage ?: "Silent token refresh failed",
                    "AUTH_REQUIRED",
                    err
                )
            }
    }

    private fun handleAuthIntentResult(call: PluginCall, data: Intent) {
        val host = activity ?: run {
            call.reject("Activity unavailable", "NO_ACTIVITY")
            return
        }
        try {
            val authResult = Identity.getAuthorizationClient(host)
                .getAuthorizationResultFromIntent(data)
            val token = authResult.accessToken
            if (token.isNullOrBlank()) {
                call.reject("Google did not return an access token", "EMPTY_TOKEN")
                return
            }
            resolveToken(call, token)
        } catch (e: Exception) {
            call.reject("Failed to complete Google sign-in", "AUTH_FAILED", e)
        }
    }

    private fun resolveToken(call: PluginCall, accessToken: String) {
        call.resolve(JSObject().apply {
            put("accessToken", accessToken)
        })
    }
}
