import React from 'react';
import { ListingForm } from '@/components/listing/ListingForm';

export const NewListing: React.FC = () => {
  return (
    <div className="py-2">
      <ListingForm />
    </div>
  );
};

export default NewListing;
