export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

interface BaseLayer {
  id: string
  name: string
  visible: boolean
}

export interface ImageLayer extends BaseLayer {
  type: 'image'
  src: string
  naturalWidth: number
  naturalHeight: number
  /** Region of the source image that is shown, in source-image pixels. */
  crop: Rect
  x: number
  y: number
  width: number
  height: number
}

export interface TextLayer extends BaseLayer {
  type: 'text'
  text: string
  x: number
  y: number
  fontSize: number
  fontFamily: string
  color: string
  strokeColor: string
}

export type Layer = ImageLayer | TextLayer
