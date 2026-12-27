package app.lunara.mobile;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;

/**
 * "Report a Bug" in the menu of the app's icon. It gives the address to the web page
 * (src/native/runtime.ts): Capacitor keeps it until the page listens, also when the app was closed.
 * A shortcut that goes directly to MainActivity closes the open screens: Android always clears them.
 */
public class ReportShortcut extends Activity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // First a normal start: Android repeats the first intent when the person comes back later from Recents.
        startActivity(getPackageManager().getLaunchIntentForPackage(getPackageName()));
        startActivity(
            new Intent(Intent.ACTION_VIEW, Uri.parse("lunara://report-a-bug"), this, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        );
        finish();
    }
}
