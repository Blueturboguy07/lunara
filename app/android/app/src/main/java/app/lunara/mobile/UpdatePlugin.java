package app.lunara.mobile;

import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.WebViewListener;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONException;

/** The plugin of update.tsx. The page draws the card and the settings of PublikUpdate.java. */
@CapacitorPlugin(name = "Update")
public class UpdatePlugin extends Plugin {
    /** The page said that nothing runs that an update would end. A page that starts, starts again or is gone did not say it. */
    static volatile boolean free;

    private final Runnable tell = () -> notifyListeners("change", state());
    private boolean hears;

    private static JSObject state() {
        try {
            return JSObject.fromJSONObject(PublikUpdate.state());
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    @Override
    public void load() {
        free = false;
        PublikUpdate.listen(tell);
    }

    /** Not in load(): Capacitor calls that while it makes the Bridge, and replaces the list of listeners after it. */
    @Override
    protected void handleOnStart() {
        if (hears) return;
        hears = true;
        getBridge().addWebViewListener(new WebViewListener() {
            @Override
            public void onPageStarted(WebView webView) {
                free = false;
            }

            @Override
            public boolean onRenderProcessGone(WebView webView, RenderProcessGoneDetail detail) {
                free = false;
                return false;
            }
        });
    }

    @Override
    protected void handleOnDestroy() {
        free = false;
        PublikUpdate.unlisten(tell);
    }

    /** One button, or only the question for the state. All of PublikUpdate belongs to the main thread. */
    @PluginMethod
    public void act(PluginCall call) {
        String what = call.getString("what", "state");
        getActivity().runOnUiThread(() -> {
            switch (what) {
                case "update": PublikUpdate.update(); break;
                case "later": PublikUpdate.later(); break;
                case "ok": PublikUpdate.ok(); break;
                case "check": PublikUpdate.check(); break;
                case "automatic": PublikUpdate.setAutomatic(true); break;
                case "by hand": PublikUpdate.setAutomatic(false); break;
                default: break;
            }
            call.resolve(state());
        });
    }

    /** "Not free" counts at once, before the main thread has time. */
    @PluginMethod
    public void free(PluginCall call) {
        free = Boolean.TRUE.equals(call.getBoolean("free"));
        getActivity().runOnUiThread(() -> { if (free) PublikUpdate.free(); });
        call.resolve();
    }
}
