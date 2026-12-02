'use client';

import { useEffect, useRef, useState } from 'react';
import type { LayerGroup, LeafletMouseEvent, Map as LeafletMap, Marker } from 'leaflet';
import type { StyleSpecification } from 'maplibre-gl';
import type { RestaurantPin } from '@/types';
import 'maplibre-gl/dist/maplibre-gl.css';

// We import Leaflet dynamically inside effects to avoid SSR issues.

export interface MapViewProps {
    pins: RestaurantPin[];
    onMapClick?: (lat: number, lng: number) => void;
    onMarkerClick?: (pin: RestaurantPin) => void;
    onCenterChange?: (lat: number, lng: number) => void;
    center?: { lat: number; lng: number };
    zoom?: number;
    focusAt?: { lat: number; lng: number } | null; // center and highlight a temporary marker
    focusZoom?: number;
    onFocusMarkerClick?: (lat: number, lng: number) => void;
    /** Bottom panel height on mobile — used to offset flyTo so the pin lands in visible area */
    mobilePanelPeekHeight?: number;
    /** Right sidebar width on desktop — used to offset flyTo so the pin lands in visible area */
    desktopSidebarWidth?: number;
    /** User's current geolocated position, shown with the user pin */
    userLocation?: { lat: number; lng: number } | null;
    /** Id of the selected saved pin, drawn with the blue fox */
    selectedPinId?: string | null;
}

// User pin: public/markers/user-human.png is 113x144 (3x), tip at 61% of the width
const USER_ICON_SIZE: [number, number] = [38, 48];
const USER_ICON_ANCHOR: [number, number] = [23, 48];
// Saved-address pins: public/markers/fox{,-green,-blue}.png are 103x144 (4x), tip centered at the bottom
const PIN_ICON_SIZE: [number, number] = [26, 36];
const SELECTED_PIN_SCALE = 1.25;

const BASEMAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';

/** Fetches the Liberty style without its POI layers, so they don't overlap our pins. */
async function loadBasemapStyle(): Promise<StyleSpecification | string> {
    try {
        const res = await fetch(BASEMAP_STYLE_URL);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const style = (await res.json()) as StyleSpecification;
        style.layers = style.layers.filter((layer) => !('source-layer' in layer && layer['source-layer'] === 'poi'));
        return style;
    } catch (e) {
        console.warn('Could not strip POI layers from basemap style, using it as is', e);
        return BASEMAP_STYLE_URL;
    }
}

export default function MapView({
    pins,
    onMapClick,
    onMarkerClick,
    onCenterChange,
    center = { lat: 48.8566, lng: 2.3522 },
    zoom = 12,
    focusAt = null,
    focusZoom = 17,
    onFocusMarkerClick,
    mobilePanelPeekHeight = 0,
    desktopSidebarWidth = 0,
    userLocation = null,
    selectedPinId = null,
}: MapViewProps) {
    const mapRef = useRef<LeafletMap | null>(null);
    const containerRef = useRef<HTMLDivElement | null>(null);
    const markersLayerRef = useRef<LayerGroup | null>(null);
    const focusMarkerRef = useRef<Marker | null>(null);
    const userMarkerRef = useRef<Marker | null>(null);
    const pinsRef = useRef<RestaurantPin[]>(pins);
    const onCenterChangeRef = useRef<((lat: number, lng: number) => void) | null>(null);
    const onMapClickRef = useRef(onMapClick);
    const focusAtRef = useRef(focusAt);
    const suppressNextCenterRef = useRef<boolean>(false);
    const mobilePanelPeekHeightRef = useRef(mobilePanelPeekHeight);
    const desktopSidebarWidthRef = useRef(desktopSidebarWidth);
    const moveEndHandlerRef = useRef<(() => void) | null>(null);
    const resizeCleanupRef = useRef<(() => void) | null>(null);
    const [mapReady, setMapReady] = useState(false);

    useEffect(() => { mobilePanelPeekHeightRef.current = mobilePanelPeekHeight; }, [mobilePanelPeekHeight]);
    useEffect(() => { desktopSidebarWidthRef.current = desktopSidebarWidth; }, [desktopSidebarWidth]);

    /** Returns an adjusted LatLng so the target point lands in the center of the visible map area. */
    function offsetCenter(map: LeafletMap, lat: number, lng: number, targetZoom: number): [number, number] {
        const isMobile = window.innerWidth < 768;
        const offsetX = isMobile ? 0 : desktopSidebarWidthRef.current / 2;
        const offsetY = isMobile ? mobilePanelPeekHeightRef.current / 2 : 0;
        if (offsetX === 0 && offsetY === 0) return [lat, lng];
        const projected = map.project([lat, lng], targetZoom);
        const adjusted = map.unproject([projected.x + offsetX, projected.y + offsetY], targetZoom);
        return [adjusted.lat, adjusted.lng];
    }

    /** Creates or moves the marker showing the user's position. */
    async function placeUserMarker(lat: number, lng: number) {
        const map = mapRef.current;
        if (!map) return;
        if (userMarkerRef.current) {
            userMarkerRef.current.setLatLng([lat, lng]);
            return;
        }
        const L = await import('leaflet');
        if (mapRef.current !== map || userMarkerRef.current) return;
        const icon = L.icon({
            iconUrl: '/markers/user-human.png',
            iconSize: USER_ICON_SIZE,
            iconAnchor: USER_ICON_ANCHOR,
            tooltipAnchor: [0, -USER_ICON_SIZE[1]],
        });
        userMarkerRef.current = L.marker([lat, lng], {
            icon,
            interactive: false,
            keyboard: false,
            zIndexOffset: 1000,
        }).addTo(map);
    }

    // Keep latest onCenterChange in a ref so event handler can call it
    useEffect(() => {
        onCenterChangeRef.current = onCenterChange ?? null;
    }, [onCenterChange]);
    useEffect(() => { onMapClickRef.current = onMapClick; }, [onMapClick]);
    useEffect(() => { focusAtRef.current = focusAt; }, [focusAt]);

    // Init map once
    useEffect(() => {
        let destroyed = false;
        (async () => {
            const L = await import('leaflet');
            if (destroyed) return;

            // Fix default icon paths in bundlers by using CDN
            L.Icon.Default.mergeOptions({
                iconUrl: 'marker-icon.png',
                iconRetinaUrl: 'marker-icon-2x.png',
                shadowUrl: 'marker-shadow.png',
            });

            const map = L.map(containerRef.current as HTMLDivElement).setView([center.lat, center.lng], zoom);
            mapRef.current = map;

            // Vector basemap: OpenFreeMap "Liberty" style rendered by MapLibre GL inside Leaflet
            const [{ maplibreGL }, { setWorkerUrl }, style] = await Promise.all([
                import('@maplibre/maplibre-gl-leaflet'),
                import('maplibre-gl'),
                loadBasemapStyle(),
            ]);
            if (destroyed) return;
            // MapLibre resolves its worker next to its own module, which the bundler moves: point it at the emitted file
            setWorkerUrl(new URL('maplibre-gl/dist/maplibre-gl-worker.mjs', import.meta.url).href);
            maplibreGL({ style }).addTo(map);

            // Markers don't bubble their clicks, so this only fires outside a pin
            map.on('click', (e: LeafletMouseEvent) => {
                const { lat, lng } = e.latlng;
                onMapClickRef.current?.(lat, lng);
            });

            // Emit center changes
            const handleMoveEnd = () => {
                if (suppressNextCenterRef.current) {
                    suppressNextCenterRef.current = false;
                    return;
                }
                const c = map.getCenter();
                const fn = onCenterChangeRef.current;
                if (fn) fn(c.lat, c.lng);
            };
            map.on('moveend', handleMoveEnd);
            moveEndHandlerRef.current = handleMoveEnd;

            // Layer to hold markers for easier refresh
            markersLayerRef.current = L.layerGroup().addTo(map);

            // Move zoom control to bottom-right
            map.zoomControl.setPosition('bottomright');

            // Add a control button to center on user's current location
            const locateControl = new L.Control({ position: 'bottomright' });
            locateControl.onAdd = function () {
                const container = L.DomUtil.create('div', 'leaflet-bar');
                const btn = L.DomUtil.create('button', '', container) as HTMLButtonElement;
                btn.type = 'button';
                btn.title = 'Center on your location';
                btn.setAttribute('aria-label', 'Center on your location');
                btn.textContent = '📍';
                // Basic styling to make it visible even if Leaflet CSS is missing
                btn.style.width = '32px';
                btn.style.height = '32px';
                btn.style.lineHeight = '32px';
                btn.style.fontSize = '18px';
                btn.style.background = 'white';
                btn.style.border = '1px solid #ccc';
                btn.style.cursor = 'pointer';
                btn.style.borderRadius = '4px';
                btn.style.boxShadow = '0 1px 3px rgba(0,0,0,0.2)';
                // Prevent map interactions when clicking the button
                L.DomEvent.disableClickPropagation(btn);
                L.DomEvent.on(btn, 'click', () => {
                    if (!navigator.geolocation) {
                        console.warn('Geolocation not supported by this browser');
                        return;
                    }
                    btn.disabled = true;
                    navigator.geolocation.getCurrentPosition(
                        (pos) => {
                            const { latitude, longitude } = pos.coords;
                            suppressNextCenterRef.current = true;
                            map.flyTo([latitude, longitude], 18, { duration: 0.5 });
                            placeUserMarker(latitude, longitude).catch((e) => console.error('placeUserMarker failed', e));
                            btn.disabled = false;
                        },
                        (err) => {
                            console.warn('Geolocation error:', err);
                            btn.disabled = false;
                        },
                        { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
                    );
                });
                return container;
            };
            locateControl.addTo(map);

            // initial draw
            redrawMarkers().catch((e) => console.error('redrawMarkers failed', e));

            // ensure size is correct after mount and on orientation/resize
            setTimeout(() => { map.invalidateSize(); setMapReady(true); }, 0);
            const onResize = () => map.invalidateSize();
            window.addEventListener('resize', onResize);
            // some mobile browsers fire orientationchange without resize
            window.addEventListener('orientationchange', onResize);
            resizeCleanupRef.current = () => {
                window.removeEventListener('resize', onResize);
                window.removeEventListener('orientationchange', onResize);
            };
        })();

        return () => {
            destroyed = true;
            if (mapRef.current) {
                const map = mapRef.current;
                if (moveEndHandlerRef.current) map.off('moveend', moveEndHandlerRef.current);
                resizeCleanupRef.current?.();
                map.remove();
                userMarkerRef.current = null;
                mapRef.current = null;
            }
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Redraw markers when pins or the selection change
    useEffect(() => {
        pinsRef.current = pins;
        redrawMarkers().catch((e) => console.error('redrawMarkers failed', e));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [pins, selectedPinId]);

    // React to center/zoom prop changes after map is initialized.
    // Skip if focusAt is active — focusAt takes priority over the background center.
    // focusAt is read from a ref: clearing the focus must leave the map where it is.
    useEffect(() => {
        if (!mapReady || !mapRef.current) return;
        if (focusAtRef.current) return;
        const map = mapRef.current;
        suppressNextCenterRef.current = true;
        const [adjLat, adjLng] = offsetCenter(map, center.lat, center.lng, zoom);
        map.flyTo([adjLat, adjLng], zoom, { duration: 0.5 });
    }, [center?.lat, center?.lng, zoom, mapReady]);

    // Show the user pin at the geolocated position
    useEffect(() => {
        if (!mapReady || !userLocation) return;
        placeUserMarker(userLocation.lat, userLocation.lng).catch((e) => console.error('placeUserMarker failed', e));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [userLocation?.lat, userLocation?.lng, mapReady]);

    // React to focusAt changes: center and add temporary marker.
    // Also re-runs when mapReady flips to true, so a focusAt set before the map
    // finished initializing is not silently dropped.
    useEffect(() => {
        if (!mapReady || !mapRef.current) return;
        const map = mapRef.current;
        (async () => {
            const L = await import('leaflet');
            if (focusMarkerRef.current) {
                focusMarkerRef.current.remove();
                focusMarkerRef.current = null;
            }
            if (focusAt) {
                suppressNextCenterRef.current = true;
                const [adjLat, adjLng] = offsetCenter(map, focusAt.lat, focusAt.lng, focusZoom);
                map.flyTo([adjLat, adjLng], focusZoom, { duration: 0.5 });
                // A saved pin already sits here (shown as the blue fox): no extra marker
                const onSavedPin = pinsRef.current.some(
                    (p) => p.position.lat === focusAt.lat && p.position.lng === focusAt.lng,
                );
                if (onSavedPin) return;
                // Add a highlighted marker (default icon)
                const marker = L.marker([focusAt.lat, focusAt.lng]);
                marker.addTo(map);
                if (onFocusMarkerClick) {
                    marker.on('click', () => onFocusMarkerClick(focusAt.lat, focusAt.lng));
                }
                focusMarkerRef.current = marker;
            }
        })();
         
    }, [focusAt, focusZoom, onFocusMarkerClick, mapReady]);

    /** Blue when selected, green once tried, orange otherwise. */
    function foxIconUrl(pin: RestaurantPin) {
        if (pin.id === selectedPinId) return '/markers/fox-blue.png';
        return pin.status === 'deja-essaye' ? '/markers/fox-green.png' : '/markers/fox.png';
    }

    async function redrawMarkers() {
        const L = await import('leaflet');
        const layer = markersLayerRef.current;
        if (!layer) return;
        layer.clearLayers();

        pins.forEach((pin) => {
            const isSelected = pin.id === selectedPinId;
            const scale = isSelected ? SELECTED_PIN_SCALE : 1;
            const [w, h] = PIN_ICON_SIZE.map((v) => Math.round(v * scale)) as [number, number];
            const icon = L.icon({
                iconUrl: foxIconUrl(pin),
                iconSize: [w, h],
                iconAnchor: [Math.round(w / 2), h],
                tooltipAnchor: [0, -h],
            });
            const marker = L.marker([pin.position.lat, pin.position.lng], {
                icon,
                riseOnHover: true,
                zIndexOffset: isSelected ? 500 : 0,
            });
            marker.addTo(layer);
            marker.bindTooltip(pin.name, { permanent: false, direction: 'top' });
            if (onMarkerClick) {
                marker.on('click', () => onMarkerClick(pin));
            }
        });
    }

    return <div ref={containerRef} className="h-full w-full" />;
}
