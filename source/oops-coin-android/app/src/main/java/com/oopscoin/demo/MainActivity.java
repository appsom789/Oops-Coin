package com.oopscoin.demo;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.Build;
import android.content.pm.PackageManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.util.Log;

import com.google.firebase.auth.FirebaseAuth;
import com.google.firebase.auth.FirebaseUser;
import com.google.android.gms.tasks.Tasks;
import java.util.concurrent.TimeUnit;

import org.json.JSONObject;

// Preview build: email/password Firebase authentication only; Google sign-in flow is disabled.
public class MainActivity extends Activity {
    private static final int REQUEST_FILE = 1;
    private static final int REQUEST_MEDIA_PERMISSION = 2;
    private static final int REQUEST_NOTIFICATION_PERMISSION = 3;
    private WebChromeClient.FileChooserParams pendingChooser;
    private WebView web;
    private ValueCallback<Uri[]> picker;
    private FirebaseAuth auth;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        auth = FirebaseAuth.getInstance();

        web = new WebView(this);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setSupportZoom(false);
        web.addJavascriptInterface(new AuthBridge(), "AndroidAuth");
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri uri = r.getUrl();
                if ("file".equals(uri.getScheme())) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, uri)); } catch (Exception ignored) { }
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (picker != null) picker.onReceiveValue(null);
                picker = cb;
                pendingChooser = p;
                requestMediaPermissionThenOpenPicker();
                return true;
            }
        });
        setContentView(web);
        web.loadUrl("file:///android_asset/index.html");
        requestNotificationPermission();
    }

    @Override protected void onResume() {
        super.onResume();
        if (web != null) web.post(() -> web.evaluateJavascript(
                "window.onAppResume && window.onAppResume()", null));
    }

    private void authResult(boolean ok, String message, FirebaseUser user) {
        String email = user == null ? "" : user.getEmail();
        String name = user == null ? "" : user.getDisplayName();
        String js = "window.onNativeAuthResult && window.onNativeAuthResult("
                + ok + "," + JSONObject.quote(message == null ? "" : message) + ","
                + JSONObject.quote(email == null ? "" : email) + ","
                + JSONObject.quote(name == null ? "" : name) + ")";
        runOnUiThread(() -> web.evaluateJavascript(js, null));
    }

    private String safeMessage(Exception e) {
        String m = e == null ? "Authentication failed. Please try again." : e.getMessage();
        if (m == null || m.trim().isEmpty()) return "Authentication failed. Please try again.";
        return m.replace("Firebase:", "").trim();
    }

    private class AuthBridge {
        @JavascriptInterface public String getCurrentEmail() {
            FirebaseUser user = auth.getCurrentUser();
            return user == null || user.getEmail() == null ? "" : user.getEmail();
        }

        @JavascriptInterface public String getIdToken() {
            FirebaseUser user = auth.getCurrentUser();
            if (user == null) return "";
            try {
                return Tasks.await(user.getIdToken(false), 10, TimeUnit.SECONDS).getToken();
            } catch (Exception e) {
                Log.w("OopsCoin", "Could not obtain Firebase ID token for inbox request", e);
                return "";
            }
        }

        @JavascriptInterface public void login(String email, String password) {
            auth.signInWithEmailAndPassword(email.trim(), password)
                    .addOnCompleteListener(task -> authResult(task.isSuccessful(),
                            task.isSuccessful() ? "Login successful." : safeMessage(task.getException()),
                            task.isSuccessful() ? task.getResult().getUser() : null));
        }

        @JavascriptInterface public void createAccount(String email, String password) {
            auth.createUserWithEmailAndPassword(email.trim(), password)
                    .addOnCompleteListener(task -> authResult(task.isSuccessful(),
                            task.isSuccessful() ? "Account created successfully." : safeMessage(task.getException()),
                            task.isSuccessful() ? task.getResult().getUser() : null));
        }

        @JavascriptInterface public void resetPassword(String email) {
            auth.sendPasswordResetEmail(email.trim())
                    .addOnCompleteListener(task -> authResult(task.isSuccessful(),
                            task.isSuccessful() ? "Password reset email sent. Check your inbox." : safeMessage(task.getException()),
                            null));
        }

        @JavascriptInterface public void logout() {
            auth.signOut();
            runOnUiThread(() -> authResult(true, "Logged out.", null));
        }
    }

    private void requestNotificationPermission() {
        if (Build.VERSION.SDK_INT >= 33 &&
                checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, REQUEST_NOTIFICATION_PERMISSION);
        }
    }

    private void requestMediaPermissionThenOpenPicker() {
        if (Build.VERSION.SDK_INT >= 34) {
            boolean hasImages = checkSelfPermission("android.permission.READ_MEDIA_IMAGES") == PackageManager.PERMISSION_GRANTED;
            boolean hasVideos = checkSelfPermission("android.permission.READ_MEDIA_VIDEO") == PackageManager.PERMISSION_GRANTED;
            boolean hasSelected = checkSelfPermission("android.permission.READ_MEDIA_VISUAL_USER_SELECTED") == PackageManager.PERMISSION_GRANTED;
            if (!hasImages && !hasVideos && !hasSelected) {
                requestPermissions(new String[]{
                        "android.permission.READ_MEDIA_IMAGES",
                        "android.permission.READ_MEDIA_VIDEO",
                        "android.permission.READ_MEDIA_VISUAL_USER_SELECTED"
                }, REQUEST_MEDIA_PERMISSION);
                return;
            }
        } else if (Build.VERSION.SDK_INT >= 33) {
            if (checkSelfPermission("android.permission.READ_MEDIA_IMAGES") != PackageManager.PERMISSION_GRANTED &&
                    checkSelfPermission("android.permission.READ_MEDIA_VIDEO") != PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[]{
                        "android.permission.READ_MEDIA_IMAGES",
                        "android.permission.READ_MEDIA_VIDEO"
                }, REQUEST_MEDIA_PERMISSION);
                return;
            }
        } else if (Build.VERSION.SDK_INT >= 23 &&
                checkSelfPermission("android.permission.READ_EXTERNAL_STORAGE") != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{"android.permission.READ_EXTERNAL_STORAGE"}, REQUEST_MEDIA_PERMISSION);
            return;
        }
        openPendingPicker();
    }

    private void openPendingPicker() {
        if (pendingChooser == null || picker == null) return;
        try {
            startActivityForResult(pendingChooser.createIntent(), REQUEST_FILE);
        } catch (Exception e) {
            picker.onReceiveValue(null);
            picker = null;
        }
        pendingChooser = null;
    }

    @Override public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQUEST_MEDIA_PERMISSION) {
            // The system document picker can still open even if broad media access is denied.
            openPendingPicker();
        }
    }

    @Override protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req == REQUEST_FILE && picker != null) {
            picker.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(res, data));
            picker = null;
            return;
        }
    }

    @Override public void onBackPressed() {
        web.evaluateJavascript("view&&view!='home'&&view!='login'?(back(),true):false",
                done -> { if (!"true".equals(done)) finish(); });
    }
}
