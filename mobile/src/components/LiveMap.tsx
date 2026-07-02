import React, { useRef, useEffect, useMemo } from 'react'
import { WebView } from 'react-native-webview'
import { View, StyleSheet } from 'react-native'

interface Props {
  points: { lat: number; lng: number }[]
  plannedCoords?: [number, number][]
  style?: object
}

function buildInitialHtml() {
  return `<!DOCTYPE html>
<html>
<head>
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0">
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"/>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body, #map { height: 100%; width: 100%; }
</style>
</head>
<body>
<div id="map"></div>
<script>
  var map = L.map('map', { zoomControl: false, attributionControl: false }).setView([46.5, 2.5], 6);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png').addTo(map);

  var plannedAllCoords = [];
  var remainingLine = null;
  var liveLine = L.polyline([], { color: '#2563eb', weight: 4 }).addTo(map);
  var posMarker = null;
  var firstPoint = true;

  function closestIdx(coords, pos) {
    var minD = Infinity, idx = 0;
    for (var i = 0; i < coords.length; i++) {
      var dlat = coords[i][0] - pos[0];
      var dlng = coords[i][1] - pos[1];
      var d = dlat * dlat + dlng * dlng;
      if (d < minD) { minD = d; idx = i; }
    }
    return idx;
  }

  function trimRemaining(currentPos) {
    if (!remainingLine || plannedAllCoords.length < 2) return;
    var idx = closestIdx(plannedAllCoords, currentPos);
    var remaining = plannedAllCoords.slice(idx);
    remainingLine.setLatLngs(remaining.length > 1 ? remaining : []);
  }

  function updatePos(coords) {
    if (!coords.length) return;
    var last = coords[coords.length - 1];
    if (posMarker) map.removeLayer(posMarker);
    posMarker = L.circleMarker(last, { radius: 9, color: '#fff', fillColor: '#2563eb', fillOpacity: 1, weight: 3 }).addTo(map);
    if (firstPoint) {
      map.setView(last, 16);
      firstPoint = false;
    } else {
      map.panTo(last, { animate: true, duration: 0.5 });
    }
  }

  window.updateMap = function(newLiveCoords) {
    liveLine.setLatLngs(newLiveCoords);
    updatePos(newLiveCoords);
    if (newLiveCoords.length > 0) {
      trimRemaining(newLiveCoords[newLiveCoords.length - 1]);
    }
  };

  window.setPlannedRoute = function(coords) {
    plannedAllCoords = coords;
    if (remainingLine) { map.removeLayer(remainingLine); remainingLine = null; }
    if (coords.length > 1) {
      remainingLine = L.polyline(coords, { color: '#f97316', weight: 3, dashArray: '10,7', opacity: 0.85 }).addTo(map);
      remainingLine.bringToBack();
      if (firstPoint) {
        map.fitBounds(remainingLine.getBounds(), { padding: [20, 20] });
      }
    }
  };
</script>
</body>
</html>`
}

export default function LiveMap({ points, plannedCoords, style }: Props) {
  const webRef = useRef<WebView>(null)
  const webReadyRef = useRef(false)
  const prevCountRef = useRef(0)
  const prevPlannedRef = useRef<[number, number][] | undefined>()
  const pendingPlannedRef = useRef<[number, number][] | undefined>()
  const initialHtml = useMemo(() => buildInitialHtml(), [])

  function injectPlanned(coords: [number, number][]) {
    const json = JSON.stringify(coords)
    webRef.current?.injectJavaScript(`window.setPlannedRoute(${json}); true;`)
  }

  useEffect(() => {
    if (!webRef.current || points.length === prevCountRef.current) return
    prevCountRef.current = points.length
    const coords = JSON.stringify(points.map(p => [p.lat, p.lng]))
    webRef.current.injectJavaScript(`window.updateMap(${coords}); true;`)
  }, [points])

  useEffect(() => {
    if (!plannedCoords || plannedCoords === prevPlannedRef.current) return
    prevPlannedRef.current = plannedCoords
    if (webReadyRef.current) {
      injectPlanned(plannedCoords)
    } else {
      pendingPlannedRef.current = plannedCoords
    }
  }, [plannedCoords])

  function handleLoadEnd() {
    webReadyRef.current = true
    if (pendingPlannedRef.current) {
      injectPlanned(pendingPlannedRef.current)
      pendingPlannedRef.current = undefined
    }
  }

  return (
    <View style={[styles.container, style]}>
      <WebView
        ref={webRef}
        originWhitelist={['*']}
        source={{ html: initialHtml }}
        style={styles.webview}
        scrollEnabled={false}
        javaScriptEnabled
        onLoadEnd={handleLoadEnd}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  container: { overflow: 'hidden' },
  webview: { flex: 1, backgroundColor: 'transparent' },
})
