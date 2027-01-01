import React from 'react';
import { Input, type InputProps } from './Input';

export interface DatePickerProps extends Omit<InputProps, 'type'> {}

export const DatePicker = React.forwardRef<HTMLInputElement, DatePickerProps>(
  (props, ref) => {
    return <Input ref={ref} type="date" {...props} />;
  }
);

DatePicker.displayName = 'DatePicker';
