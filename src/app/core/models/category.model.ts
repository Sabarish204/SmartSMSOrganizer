export type CategoryId =
  | 'all'
  | 'personal'
  | 'banking'
  | 'transactions'
  | 'otp'
  | 'bills'
  | 'promotions'
  | 'offers'
  | 'travel'
  | 'business'
  | 'spam'
  | 'unknown';

export interface MessageCategoryMeta {
  id: CategoryId;
  label: string;
  colorVar: string;
  icon: string;
  description: string;
}

export const MESSAGE_CATEGORIES: readonly MessageCategoryMeta[] = [
  {
    id: 'all',
    label: 'All Messages',
    colorVar: '--cat-all',
    icon: 'inbox',
    description: 'Every organized SMS thread',
  },
  {
    id: 'personal',
    label: 'Personal',
    colorVar: '--cat-personal',
    icon: 'user',
    description: 'Conversations with contacts',
  },
  {
    id: 'banking',
    label: 'Banking',
    colorVar: '--cat-banking',
    icon: 'landmark',
    description: 'Bank alerts & account updates',
  },
  {
    id: 'transactions',
    label: 'Transactions',
    colorVar: '--cat-transactions',
    icon: 'wallet',
    description: 'Debits, credits & UPI activity',
  },
  {
    id: 'otp',
    label: 'OTP',
    colorVar: '--cat-otp',
    icon: 'key-round',
    description: 'One-time verification codes',
  },
  {
    id: 'bills',
    label: 'Bills',
    colorVar: '--cat-bills',
    icon: 'receipt',
    description: 'Utilities, rent & due alerts',
  },
  {
    id: 'promotions',
    label: 'Promotions',
    colorVar: '--cat-promotions',
    icon: 'megaphone',
    description: 'Marketing & brand campaigns',
  },
  {
    id: 'offers',
    label: 'Offers',
    colorVar: '--cat-offers',
    icon: 'tag',
    description: 'Discounts, coupons & cashback',
  },
  {
    id: 'travel',
    label: 'Travel',
    colorVar: '--cat-travel',
    icon: 'plane',
    description: 'Flights, trains, PNR & cabs',
  },
  {
    id: 'business',
    label: 'Business',
    colorVar: '--cat-business',
    icon: 'briefcase',
    description: 'Orders, deliveries & services',
  },
  {
    id: 'spam',
    label: 'Spam',
    colorVar: '--cat-spam',
    icon: 'shield-alert',
    description: 'Blocked & suspicious senders',
  },
  {
    id: 'unknown',
    label: 'Unknown',
    colorVar: '--cat-unknown',
    icon: 'help-circle',
    description: 'Unsorted or new senders',
  },
] as const;

export function getCategoryMeta(id: CategoryId): MessageCategoryMeta {
  return MESSAGE_CATEGORIES.find((cat) => cat.id === id) ?? MESSAGE_CATEGORIES[MESSAGE_CATEGORIES.length - 1];
}
