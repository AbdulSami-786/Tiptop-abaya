export type StockStatus = 'ready_to_ship' | 'made_to_order'
export type PaymentMethod = 'cod' | 'bank' | 'jazzcash' | 'easypaisa'
export type OrderStatus = 'New' | 'Confirmed' | 'Dispatched' | 'Delivered' | 'Cancelled' | 'Returned'

export interface Variant {
  sku: string
  color: string
  size: string
  stock: number
  allowBackorder: boolean
}

export interface ProductColor {
  name: string
  hex: string
}

export interface Product {
  id: number
  handle: string
  title: string
  sku: string
  category: string
  style: string
  fabric: string
  colors: ProductColor[]
  sizes: string[]
  price: number
  compareAtPrice: number | null
  stockStatus: StockStatus
  deliveryNote: string
  badges: string[]
  description: string
  details: string[]
  care: string[]
  images: string[]
  featured: boolean
  sortOrder: number
  modelNote: string
  variants: Variant[]
}

export interface Collection {
  handle: string
  title: string
  description: string
  filterField: string
  filterValue: string
  tileImage: string
  showOnHome: boolean
  sortOrder: number
}

export interface Banner {
  id: string
  placement: 'hero' | 'promo'
  desktopImage: string
  mobileImage: string
  eyebrow: string
  heading: string
  subheading: string
  buttonText: string
  buttonLink: string
  overlay: boolean
  sortOrder: number
}

export interface Review {
  id: string
  productHandle: string
  name: string
  city: string
  rating: number
  text: string
  photoUrl: string
  verified: boolean
  createdAt: string
}

export interface City {
  city: string
  province: string
  deliveryDays: string
  codAvailable: boolean
}

export type Settings = Record<string, string>

export interface Catalog {
  products: Product[]
  collections: Collection[]
  banners: Banner[]
  reviews: Review[]
  cities: City[]
  settings: Settings
  generatedAt: string
}

/** Server response for a placed order. */
export interface OrderResult {
  orderId: string
  total: number
  subtotal: number
  deliveryFee: number
  codFee: number
  /** 0 for Karachi */
  advanceAmount: number
  balanceDue: number
  paymentStatus: string
  eta: string
  paymentMethod: PaymentMethod
  items: OrderResultItem[]
  customerName: string
  phone: string
  city: string
  createdAt: string
}

export interface OrderResultItem {
  sku: string
  handle: string
  title: string
  color: string
  size: string
  qty: number
  hijab: boolean
  unitPrice: number
  lineTotal: number
}

export interface OrderLineError {
  sku: string
  message: string
  available?: number
}

export interface TrackResult {
  orderId: string
  status: OrderStatus
  createdAt: string
  trackingNumber: string
  city: string
  total: number
  items: { title: string; color: string; size: string; qty: number }[]
}
