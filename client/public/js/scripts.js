// scripts.js

document.addEventListener('DOMContentLoaded', function() {
    // Grab all elements that should trigger a sweetalert
    let deleteButtons = document.querySelectorAll('.sa-delete');
  
    deleteButtons.forEach(btn => {
      btn.addEventListener('click', function(e) {
        e.preventDefault(); // prevent normal form submission
  
        Swal.fire({
          title: 'Are you sure?',
          text: "You won't be able to revert this!",
          icon: 'warning',
          showCancelButton: true,
          confirmButtonColor: '#d33',
          cancelButtonColor: '#999',
          confirmButtonText: 'Yes, delete it!'
        }).then((result) => {
          if (result.isConfirmed) {
            // Submit the form
            btn.closest('form').submit();
          }
        });
  
      });
    });
  });
  