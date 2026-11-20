import { cva, type VariantProps } from 'class-variance-authority';
import { Slot } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold transition-colors disabled:pointer-events-none disabled:opacity-60 [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        primary: 'bg-primary text-on-primary hover:bg-primary-hover active:bg-primary-active',
        secondary: 'border border-line bg-surface text-heading hover:bg-accent-soft',
        ghost: 'text-heading hover:bg-accent-soft',
        inverse: 'border border-white/40 text-white hover:bg-white/10',
        link: 'min-h-6 px-0 pointer-coarse:min-h-11 font-medium text-accent underline-offset-4 hover:underline',
      },
      size: {
        md: '',
        lg: 'min-h-12 text-base',
        sm: 'min-h-9 px-3 pointer-coarse:min-h-11 pointer-coarse:min-w-11',
      },
      block: { true: 'w-full' },
    },
    defaultVariants: { variant: 'primary', size: 'md' },
  },
);

export type ButtonProps = ComponentProps<'button'> &
  VariantProps<typeof buttonVariants> & { asChild?: boolean };

export function Button({ className, variant, size, block, asChild, ...props }: ButtonProps) {
  const Comp = asChild ? Slot.Root : 'button';
  return (
    <Comp
      data-slot="button"
      className={cn(buttonVariants({ variant, size, block }), className)}
      {...props}
    />
  );
}
