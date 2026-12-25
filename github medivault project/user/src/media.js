export const PHOTO = {Tablet:'https://images.unsplash.com/photo-1584308666744-24d5c474f2ae?auto=format&fit=crop&w=900&q=85',Capsule:'https://images.unsplash.com/photo-1576602976047-174e57a47881?auto=format&fit=crop&w=900&q=85',Syrup:'https://images.unsplash.com/photo-1607619056574-7b8d3ee536b2?auto=format&fit=crop&w=900&q=85',Cream:'https://images.unsplash.com/photo-1608248543803-ba4f8c70ae0b?auto=format&fit=crop&w=900&q=85',Shampoo:'https://images.unsplash.com/photo-1608571423902-eed4a5ad8108?auto=format&fit=crop&w=900&q=85',Tonic:'https://images.unsplash.com/photo-1556229010-6c3f2c9ca5f8?auto=format&fit=crop&w=900&q=85',Sachet:'https://images.unsplash.com/photo-1585232351009-aa87416fca90?auto=format&fit=crop&w=900&q=85',Ointment:'https://images.unsplash.com/photo-1607619056574-7b8d3ee536b2?auto=format&fit=crop&w=900&q=85',Drops:'https://images.unsplash.com/photo-1587854692152-cbe660dbde88?auto=format&fit=crop&w=900&q=85',Healthcare:'https://images.unsplash.com/photo-1576091160399-112ba8d25d1d?auto=format&fit=crop&w=1400&q=85',Sales:'https://images.unsplash.com/photo-1585435557343-3b092031a831?auto=format&fit=crop&w=1000&q=85',Pharmacy:'https://images.unsplash.com/photo-1576602976047-174e57a47881?auto=format&fit=crop&w=1200&q=85'};
const local = { Tablet: '/images/tablet.svg', Capsule: '/images/capsule.svg', Syrup: '/images/syrup.svg', Tonic: '/images/syrup.svg', Drops: '/images/capsule.svg' };

// Own image URL first; otherwise the category photo used in the old project.
export const medImage = (m) => (m.image && !m.image.endsWith('.svg') ? m.image : PHOTO[m.category] || PHOTO.Healthcare);

// If a photo cannot load (offline, removed), show the local drawing instead.
export const onImgError = (category) => (e) => {
  e.currentTarget.onerror = null;
  e.currentTarget.src = local[category] || '/images/healthcare.svg';
};
