package dev.gt.check;

import android.app.Activity;
import android.os.Bundle;
import android.util.Log;
import java.nio.charset.StandardCharsets;

public final class Main extends Activity {
    private static native byte[] report();

    private static void log(String where) {
        String text = new String(report(), StandardCharsets.UTF_8);
        for (String line : (text.isEmpty() ? "ok" : text.trim()).split("\n")) {
            Log.i("gt-check", where + ": " + line);
        }
    }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        System.loadLibrary("check");
        log("main");
        // A second thread needs its own formatters and frees them on exit.
        Thread worker = new Thread(() -> log("worker"));
        worker.start();
        try {
            worker.join();
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
        }
        Log.i("gt-check", "done");
    }
}
