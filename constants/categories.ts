export interface Category {
  id: string;
  name: string;
  icon: string;
  color: string;
  is_default: 1;
  parent_id: null;
}

export const DEFAULT_CATEGORIES: ReadonlyArray<Category> = [
  {
    id: 'cat-alimentacion',
    name: 'Alimentación',
    icon: 'restaurant-outline',
    color: '#E74C3C',
    is_default: 1,
    parent_id: null,
  },
  {
    id: 'cat-transporte',
    name: 'Transporte',
    icon: 'car-outline',
    color: '#3498DB',
    is_default: 1,
    parent_id: null,
  },
  {
    id: 'cat-salud',
    name: 'Salud',
    icon: 'medkit-outline',
    color: '#E91E63',
    is_default: 1,
    parent_id: null,
  },
  {
    id: 'cat-vivienda',
    name: 'Vivienda',
    icon: 'home-outline',
    color: '#9B59B6',
    is_default: 1,
    parent_id: null,
  },
  {
    id: 'cat-servicios',
    name: 'Servicios',
    icon: 'flash-outline',
    color: '#F39C12',
    is_default: 1,
    parent_id: null,
  },
  {
    id: 'cat-entretenimiento',
    name: 'Entretenimiento',
    icon: 'film-outline',
    color: '#8E44AD',
    is_default: 1,
    parent_id: null,
  },
  {
    id: 'cat-indumentaria',
    name: 'Indumentaria',
    icon: 'shirt-outline',
    color: '#2ECC71',
    is_default: 1,
    parent_id: null,
  },
  {
    id: 'cat-educacion',
    name: 'Educación',
    icon: 'school-outline',
    color: '#16A085',
    is_default: 1,
    parent_id: null,
  },
  {
    id: 'cat-sueldo-ingreso',
    name: 'Sueldo / Ingreso',
    icon: 'cash-outline',
    color: '#27AE60',
    is_default: 1,
    parent_id: null,
  },
  {
    id: 'cat-transferencia-familiar',
    name: 'Transferencia a familiar',
    icon: 'people-outline',
    color: '#2980B9',
    is_default: 1,
    parent_id: null,
  },
  {
    id: 'cat-transferencia-amigo',
    name: 'Transferencia a amigo',
    icon: 'person-outline',
    color: '#1ABC9C',
    is_default: 1,
    parent_id: null,
  },
  {
    id: 'cat-impuestos',
    name: 'Impuestos',
    icon: 'document-text-outline',
    color: '#7F8C8D',
    is_default: 1,
    parent_id: null,
  },
  {
    id: 'cat-inversion',
    name: 'Inversión',
    icon: 'trending-up-outline',
    color: '#D35400',
    is_default: 1,
    parent_id: null,
  },
  {
    id: 'cat-otros',
    name: 'Otros',
    icon: 'ellipsis-horizontal-outline',
    color: '#95A5A6',
    is_default: 1,
    parent_id: null,
  },
] as const;
