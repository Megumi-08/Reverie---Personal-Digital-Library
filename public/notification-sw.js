// REVERIE Offline-First Local Notification Service Worker Handler
// Imported by the VitePWA Workbox Service Worker so tapping a system
// notification cleanly focuses or opens the installed REVERIE PWA window.

self.addEventListener('notificationclick', function (event) {
  event.notification.close();

  const targetUrl =
    (event.notification &&
      event.notification.data &&
      typeof event.notification.data.url === 'string' &&
      event.notification.data.url) ||
    '/';

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then(function (clientList) {
        for (var i = 0; i < clientList.length; i++) {
          var client = clientList[i];
          if ('focus' in client) {
            client.focus();
            if (event.notification && event.notification.data && typeof client.postMessage === 'function') {
              try {
                client.postMessage({
                  type: 'REVERIE_NOTIFICATION_CLICK',
                  data: event.notification.data,
                });
              } catch (e) {
                // Ignore postMessage failure on closing client
              }
            }
            return;
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
      })
  );
});
