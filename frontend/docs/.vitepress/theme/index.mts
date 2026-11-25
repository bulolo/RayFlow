import DefaultTheme from 'vitepress/theme'
import type { Zoom } from 'medium-zoom'
import { onMounted, onUnmounted, watch } from 'vue'
import { useRoute } from 'vitepress'
import './custom.css'

const zoomableImages = '.vp-doc .screenshot-grid img, .vp-doc p > img:not(.no-zoom)'
let imageZoom: Zoom | undefined

export default {
  extends: DefaultTheme,
  setup() {
    const route = useRoute()
    let mounted = false

    function refreshImageZoom() {
      imageZoom?.detach().attach(zoomableImages)
    }

    onMounted(async () => {
      mounted = true
      const { default: mediumZoom } = await import('medium-zoom')
      if (!mounted) return
      // medium-zoom installs document listeners for the lifetime of each instance.
      imageZoom ??= mediumZoom({
        background: 'rgba(15, 23, 42, 0.82)',
        margin: 32,
      })
      refreshImageZoom()
    })

    watch(() => route.path, refreshImageZoom, { flush: 'post' })
    onUnmounted(() => {
      mounted = false
      imageZoom?.detach()
    })
  },
}
